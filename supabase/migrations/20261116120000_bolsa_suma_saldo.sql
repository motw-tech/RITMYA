-- La bolsa se suma al saldo (16/11/2026): si una campaña tiene 3.000 €, el artista tiene 3.000 € para gastar en ella.
-- Al publicarse una campaña con bolsa (o al subirle la bolsa) se apunta en el saldo de la organización un movimiento
-- «Bolsa de la campaña «…»» con lo que le falte: primero cuenta el saldo libre que ya tuviera (ingresos o lo que sobró
-- de otras campañas), así que nunca se apunta dos veces el mismo dinero. Si se le baja la bolsa, o la campaña se cancela
-- o termina (y otra vez al repartir los premios), lo que no se ha gastado de ese movimiento se retira. Así el saldo no queda en negativo por gastar la bolsa.
-- El movimiento es un ajuste (sin servicio de Ritmya: la bolsa ya va sin él) con la campaña anotada.

-- Lo apuntado para la bolsa de una campaña (neto de retiradas).
create or replace function public.campaign_budget_funded(p_campaign uuid)
returns bigint language sql stable security definer set search_path = public as $$
  select coalesce(sum(amount_cents), 0)::bigint from public.org_transactions
  where campaign_id = p_campaign and kind = 'adjustment' and reason like 'Bolsa de la campaña%';
$$;
revoke all on function public.campaign_budget_funded(uuid) from public, anon, authenticated;
grant execute on function public.campaign_budget_funded(uuid) to service_role;

-- Saldo libre de la organización (como org_free_balance, sin la comprobación de permisos: lo usa un trigger).
create or replace function public.org_free_cents(p_org uuid)
returns bigint language sql stable security definer set search_path = public as $$
  select (select coalesce(sum(amount_cents), 0) from public.org_transactions where org_id = p_org)
       - (select coalesce(sum(
                   case when c.status in ('approved', 'active', 'paused') and c.budget_cents is not null
                        then greatest(c.budget_cents - public.campaign_spent(c.id), public.campaign_committed(c.id), 0)
                        else public.campaign_committed(c.id) end), 0)
            from public.campaigns c
           where c.org_id = p_org)::bigint;
$$;
revoke all on function public.org_free_cents(uuid) from public, anon, authenticated;
grant execute on function public.org_free_cents(uuid) to service_role;

-- Ajusta lo apuntado para la bolsa de una campaña. Se puede llamar más de una vez: solo apunta lo que falta.
create or replace function public.fund_campaign_budget(p_campaign uuid)
returns bigint language plpgsql security definer set search_path = public as $$
declare c public.campaigns; v_free bigint; v_funded bigint; v_amount bigint := 0;
begin
  select * into c from public.campaigns where id = p_campaign;
  if not found then return 0; end if;
  v_free := public.org_free_cents(c.org_id);
  v_funded := public.campaign_budget_funded(c.id);
  if c.status in ('approved', 'active', 'paused') and c.budget_cents is not null then
    if v_free < 0 then
      -- Falta dinero para la bolsa: se apunta lo que falta, como mucho hasta la bolsa.
      v_amount := least(-v_free, greatest(c.budget_cents - v_funded, 0));
    elsif v_funded > c.budget_cents and v_free > 0 then
      -- Le han bajado la bolsa: se retira lo apuntado de más que siga libre.
      v_amount := -least(v_funded - c.budget_cents, v_free);
    end if;
  elsif c.status in ('finished', 'cancelled') and v_funded > 0 and v_free > 0 then
    -- Cerrada: se retira lo apuntado que no se ha gastado ni está comprometido.
    v_amount := -least(v_funded, v_free);
  end if;
  if v_amount <> 0 then
    insert into public.org_transactions (org_id, kind, amount_cents, reason, campaign_id)
    values (c.org_id, 'adjustment', v_amount,
            case when v_amount > 0 then format('Bolsa de la campaña «%s»', c.name)
                 else format('Bolsa de la campaña «%s»: lo que no se ha gastado', c.name) end,
            c.id);
  end if;
  return v_amount;
end $$;
revoke all on function public.fund_campaign_budget(uuid) from public, anon, authenticated;
grant execute on function public.fund_campaign_budget(uuid) to service_role;

create or replace function public.campaigns_fund_budget()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and new.status is not distinct from old.status and new.budget_cents is not distinct from old.budget_cents
     and new.prizes_settled_at is not distinct from old.prizes_settled_at then
    return null;
  end if;
  if new.status in ('approved', 'active', 'paused', 'finished', 'cancelled') then
    perform public.fund_campaign_budget(new.id);
  end if;
  return null;
end $$;
revoke all on function public.campaigns_fund_budget() from public, anon, authenticated;
drop trigger if exists campaigns_fund_budget on public.campaigns;
create trigger campaigns_fund_budget after insert or update of status, budget_cents, prizes_settled_at on public.campaigns
  for each row execute function public.campaigns_fund_budget();

-- Campañas ya publicadas: se les apunta ahora lo que falte (de la más antigua a la más nueva).
select public.fund_campaign_budget(id) from public.campaigns
 where status in ('approved', 'active', 'paused') and budget_cents is not null
 order by created_at;
