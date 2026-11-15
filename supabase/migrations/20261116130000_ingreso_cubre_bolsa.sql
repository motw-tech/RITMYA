-- El ingreso cubre la bolsa apuntada (16/11/2026). Con 20261116120000_bolsa_suma_saldo, una campaña publicada sin
-- saldo suficiente apunta su bolsa en el saldo («Bolsa de la campaña «…»»). Si después el artista paga y se registra
-- el ingreso, ese dinero sustituye a lo apuntado (de la campaña más antigua a la más nueva): el saldo se queda igual y
-- no se cuenta dos veces el mismo dinero. Lo que sobre del ingreso queda libre, como siempre.
-- Cambios puntuales en funciones largas: se parchea la definición vigente (pg_get_functiondef), sin saltos de línea de
-- Windows y sin hacer nada si ya está aplicado (se puede ejecutar más de una vez).

create or replace function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text)
returns void language plpgsql as $$
declare v_def text := replace(pg_get_functiondef(p_fn), E'\r', '');
begin
  p_old := replace(p_old, E'\r', '');
  p_new := replace(p_new, E'\r', '');
  if position(p_new in v_def) > 0 then return; end if;
  if position(p_old in v_def) = 0 then
    raise exception 'patch_fn: no encuentro el texto a sustituir en %', p_fn;
  end if;
  execute replace(v_def, p_old, p_new);
end $$;

-- Retira lo apuntado como bolsa hasta p_cents (lo que deja el ingreso tras el servicio). Devuelve lo cubierto.
create or replace function public.cover_campaign_budgets(p_org uuid, p_cents bigint)
returns bigint language plpgsql security definer set search_path = public as $$
declare r record; v_left bigint := greatest(coalesce(p_cents, 0), 0); v_take bigint; v_done bigint := 0;
begin
  for r in
    select c.id, c.name, public.campaign_budget_funded(c.id) as funded
    from public.campaigns c
    where c.org_id = p_org and public.campaign_budget_funded(c.id) > 0
    order by c.created_at
  loop
    exit when v_left <= 0;
    v_take := least(r.funded, v_left);
    insert into public.org_transactions (org_id, kind, amount_cents, reason, campaign_id)
    values (p_org, 'adjustment', -v_take, format('Bolsa de la campaña «%s»: cubierta por tu ingreso', r.name), r.id);
    v_left := v_left - v_take;
    v_done := v_done + v_take;
  end loop;
  return v_done;
end $$;
revoke all on function public.cover_campaign_budgets(uuid, bigint) from public, anon, authenticated;
grant execute on function public.cover_campaign_budgets(uuid, bigint) to service_role;

select pg_temp.patch_fn('public.org_transaction(uuid, text, integer, text, numeric, uuid, uuid)'::regprocedure,
$old$  perform public.log_activity(p_actor, 'org.tx_' || p_kind, 'organization', p_org::text,$old$,
$new$  -- El ingreso sustituye a la bolsa apuntada sin dinero detrás (16/11/2026).
  if p_kind = 'deposit' then
    perform public.cover_campaign_budgets(p_org, p_cents - v_fee);
  end if;
  perform public.log_activity(p_actor, 'org.tx_' || p_kind, 'organization', p_org::text,$new$);

-- El saldo que devuelve ya cuenta lo cubierto.
select pg_temp.patch_fn('public.org_transaction(uuid, text, integer, text, numeric, uuid, uuid)'::regprocedure,
$old$'balance_cents', v_balance + p_cents - v_fee);$old$,
$new$'balance_cents', (select coalesce(sum(amount_cents), 0) from public.org_transactions where org_id = p_org));$new$);

-- Si se anula un ingreso (o cualquier movimiento), las bolsas abiertas que se queden sin cubrir se vuelven a apuntar.
create or replace function public.org_tx_refund_budgets()
returns trigger language plpgsql security definer set search_path = public as $$
declare r record;
begin
  for r in select id from public.campaigns
            where org_id = new.org_id and status in ('approved', 'active', 'paused') and budget_cents is not null
            order by created_at
  loop
    perform public.fund_campaign_budget(r.id);
  end loop;
  return null;
end $$;
revoke all on function public.org_tx_refund_budgets() from public, anon, authenticated;
drop trigger if exists org_tx_refund_budgets on public.org_transactions;
create trigger org_tx_refund_budgets after insert on public.org_transactions
  for each row when (new.reversal_of is not null) execute function public.org_tx_refund_budgets();
