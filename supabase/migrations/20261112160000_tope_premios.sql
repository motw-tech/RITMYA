-- Bolsa de premios con tope (12/11/2026): el 5 % del total de la campaña, como mucho 150 € (Parámetros:
-- commissions.prize_pool_max_eur; 0 = sin tope). Con el tope, el reparto mantiene su proporción (2,5 / 1,5 / 1 →
-- 75 / 45 / 30 €). Como siempre, cada campaña guarda sus % sobre su bolsa neta (8 decimales, hacia arriba): al cambiar
-- su presupuesto u organización se recalculan (antes de repartirse), para que el tope siga siendo 150 € exactos.

-- % de premios de una campaña con su presupuesto (neto) y su organización.
create or replace function public.prize_settings_for_campaign(p_org uuid, p_budget bigint, out pct numeric, out split numeric[])
language plpgsql stable security definer set search_path = public as $$
declare s record; v_cap numeric; v_capped numeric; f numeric;
begin
  select * into s from public.prize_settings_for_org(p_org);
  pct := s.pct; split := s.split;
  v_cap := greatest(0, public.commission_pct('prize_pool_max_eur', 150)) * 100;
  if v_cap > 0 and coalesce(p_budget, 0) > 0 and pct > 0 and p_budget * pct / 100.0 > v_cap then
    v_capped := ceil(v_cap * 100.0 / p_budget * 100000000) / 100000000;
    f := v_capped / pct;
    split := (select coalesce(array_agg(ceil(x * f * 100000000) / 100000000 order by i), '{}') from unnest(s.split) with ordinality as t(x, i));
    pct := greatest(v_capped, (select coalesce(sum(x), 0) from unnest(split) as x));
  end if;
end $$;
revoke all on function public.prize_settings_for_campaign(uuid, bigint) from public, anon, authenticated;
grant execute on function public.prize_settings_for_campaign(uuid, bigint) to service_role;

-- Al crearla (igual que en la 20261110130000, con su presupuesto para el tope).
create or replace function public.campaigns_prize_defaults()
returns trigger language plpgsql security definer set search_path = public as $$
declare s record;
begin
  new.prizes_settled_at := null;
  new.prizes_awarded_cents := null;
  new.prizes_released_cents := null;
  new.prizes_note := null;
  new.prizes_no_balance_at := null;
  if new.status in ('draft', 'pending_review', 'pending_approval', 'approved') then
    select * into s from public.prize_settings_for_campaign(new.org_id, new.budget_cents);
    new.prize_pool_pct := s.pct;
    new.prize_split := s.split;
  else
    new.prize_pool_pct := null;
    new.prize_split := null;
  end if;
  return new;
end $$;

-- Al cambiar el presupuesto o la organización (sustituye a campaigns_prize_on_org_change de la 20261112110000).
create or replace function public.campaigns_prize_on_change()
returns trigger language plpgsql security definer set search_path = public as $$
declare s record;
begin
  if (new.org_id is distinct from old.org_id or new.budget_cents is distinct from old.budget_cents)
     and new.prizes_settled_at is null and old.prize_pool_pct is not null and new.status not in ('finished', 'cancelled') then
    select * into s from public.prize_settings_for_campaign(new.org_id, new.budget_cents);
    new.prize_pool_pct := s.pct;
    new.prize_split := s.split;
  end if;
  return new;
end $$;
revoke all on function public.campaigns_prize_on_change() from public, anon, authenticated;
grant execute on function public.campaigns_prize_on_change() to service_role;
drop trigger if exists campaigns_prize_on_org_change on public.campaigns;
drop function if exists public.campaigns_prize_on_org_change();
drop trigger if exists campaigns_prize_on_change on public.campaigns;
create trigger campaigns_prize_on_change before update of org_id, budget_cents on public.campaigns
  for each row execute function public.campaigns_prize_on_change();

-- Parámetro nuevo con su valor por defecto.
update public.config set value = value || '{"prize_pool_max_eur": 150}'::jsonb, updated_at = now()
 where key = 'commissions' and not (value ? 'prize_pool_max_eur');

-- Campañas sin repartir: con el tope. Bajar los premios siempre cabe (libera bolsa).
do $$
declare r record; s record;
begin
  for r in
    select c.id, c.org_id, c.budget_cents, c.prize_pool_pct from public.campaigns c
    where c.prize_pool_pct is not null and c.prize_pool_pct > 0 and c.prizes_settled_at is null
      and c.status not in ('finished', 'cancelled') and c.budget_cents is not null
  loop
    select * into s from public.prize_settings_for_campaign(r.org_id, r.budget_cents);
    continue when s.pct >= r.prize_pool_pct;
    update public.campaigns set prize_pool_pct = s.pct, prize_split = s.split where id = r.id;
  end loop;
end $$;
