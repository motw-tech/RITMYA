-- Ritmya · 11/11/2026 · SQL editor de Supabase (producción). Sustituye a servicio-20-total.sql (lo incluye).
-- 1. Servicio del 20 % del total en todas las organizaciones (docs/precios-y-comisiones.md).
-- 2. Saldos: el servicio de cada ingreso pasa a ser el de su organización, para que el saldo que ve el artista sea lo
--    que pagó (p. ej. Grupo Mundo: ingresó 1.000 € con un 10 % → veía 1.080 €; ahora 20 % → ve 1.000 €).
-- 3. Secret Novio: su bolsa de 1.000 € de total queda en 800 € netos (si aún no ha gastado nada).
-- Se puede ejecutar más de una vez (sin tablas temporales: el editor de Supabase confirma cada sentencia por separado).
-- Al final enseña el saldo de cada organización tal como lo verá el artista.
begin;

-- 1 ---------------------------------------------------------------------------------------------------------------
alter table public.organizations alter column service_pct set default 20;
update public.organizations set service_pct = 20 where service_pct = 16.6667;
update public.config set value = value || '{"artist_pct": 20}'::jsonb, updated_at = now() where key = 'commissions';

create or replace function public.org_gross_cents(p_org uuid, p_net bigint)
returns bigint language sql stable set search_path = public as $$
  select case when p_net is null then null
              else round(p_net * (100 + least(greatest(coalesce((select service_pct from public.organizations where id = p_org), 0), 0), 90)) / 100.0)::bigint end
$$;
revoke all on function public.org_gross_cents(uuid, bigint) from public, anon, authenticated;
grant execute on function public.org_gross_cents(uuid, bigint) to service_role;

do $$
declare r record; s record; v_free bigint;
begin
  for r in
    select c.id, c.org_id, c.status, c.budget_cents, c.prize_pool_pct from public.campaigns c
    where c.prize_pool_pct is not null and c.prize_pool_pct > 0 and c.prizes_settled_at is null
      and c.status not in ('finished', 'cancelled')
  loop
    select * into s from public.prize_settings_for_org(r.org_id);
    continue when s.pct <= r.prize_pool_pct;
    if r.budget_cents is not null and r.status not in ('draft', 'pending_review', 'pending_approval', 'approved') then
      v_free := public.campaign_free_cents(r.id);
      continue when v_free < floor(r.budget_cents * s.pct / 100.0) - floor(r.budget_cents * r.prize_pool_pct / 100.0);
    end if;
    update public.campaigns set prize_pool_pct = s.pct, prize_split = s.split where id = r.id;
  end loop;
end $$;

-- 2 ---------------------------------------------------------------------------------------------------------------
with i as (
  select d.id as deposit_id, f.id as fee_id, o.name as org, d.amount_cents as ingreso_cents,
         -f.amount_cents as servicio_antes_cents, round(d.amount_cents * o.service_pct / 100.0)::int as servicio_ahora_cents,
         o.service_pct
    from public.org_transactions d
    join public.organizations o on o.id = d.org_id
    join public.org_transactions f on f.parent_id = d.id and f.kind = 'fee'
   where d.kind = 'deposit'
     and not exists (select 1 from public.org_transactions x where x.reversal_of in (d.id, f.id))
     and -f.amount_cents <> round(d.amount_cents * o.service_pct / 100.0)::int
), fees as (
  update public.org_transactions t
     set amount_cents = -i.servicio_ahora_cents,
         service_pct = i.service_pct,
         reason = format('%s %% de servicio sobre el ingreso de %s', trim(to_char(i.service_pct, 'FM990.##')), public.fmt_eur(i.ingreso_cents))
    from i where t.id = i.fee_id
  returning t.id
), deposits as (
  update public.org_transactions t set service_pct = i.service_pct from i where t.id = i.deposit_id returning t.id
)
select i.org, i.ingreso_cents / 100.0 as ingreso, i.servicio_antes_cents / 100.0 as servicio_antes,
       i.servicio_ahora_cents / 100.0 as servicio_ahora
  from i;

-- 3 ---------------------------------------------------------------------------------------------------------------
update public.campaigns c
   set budget_cents = 80000,
       prize_pool_pct = (select s.pct from public.prize_settings_for_org(c.org_id) s),
       prize_split = (select s.split from public.prize_settings_for_org(c.org_id) s)
 where c.name ilike '%secret novio%' and c.budget_cents = 83333
   and c.status not in ('finished', 'cancelled') and c.prizes_settled_at is null and public.campaign_spent(c.id) = 0;

-- Resultado: saldo de cada organización (lo que ve el artista = neto ÷ 0,80) ---------------------------------------
select o.name as org, o.service_pct, public.org_balance(o.id) / 100.0 as saldo_neto,
       round(public.org_balance(o.id) * 100 / (100 - o.service_pct)) / 100.0 as saldo_que_ve_el_artista
  from public.organizations o
 where exists (select 1 from public.org_transactions t where t.org_id = o.id)
 order by o.name;

commit;
