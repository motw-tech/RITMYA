-- SQL editor de Supabase (producción): pegar DESPUÉS de desplegar la PR. Igual que la migración 20261112110000_premios_exactos.sql; se puede ejecutar más de una vez.
-- Premios siempre sobre el total (12/11/2026, docs/precios-y-comisiones.md): el 5 % del total y 2,5 / 1,5 / 1 % por
-- puesto, al céntimo (1.000 € → 50 €: 25, 15 y 10 €), sea cual sea el % de servicio de la organización.
-- La bolsa se guarda en neto, así que cada campaña guarda sus % pasados a neto (% × 100 / (100 − servicio)). Truncados a
-- cuatro decimales se quedaban cortos con servicios que no dan un número exacto (10 %: 5,5555 % → 49,99 € en vez de
-- 50 €). Ahora se guardan con ocho decimales redondeados hacia arriba y el % total nunca es menor que la suma del
-- reparto: los importes (floor de bolsa × %) salen al céntimo con cualquier presupuesto real (probado de 10 € a 7 M€ y
-- servicios del 0 al 30 %) y lo repartido nunca supera la bolsa de premios.

alter table public.campaigns alter column prize_pool_pct type numeric(12,8);
alter table public.campaigns alter column prize_split type numeric(12,8)[];
alter table public.campaign_prizes alter column pct type numeric(12,8);

create or replace function public.prize_settings_for_org(p_org uuid, out pct numeric, out split numeric[])
language plpgsql stable security definer set search_path = public as $$
declare s record; f numeric; v_service numeric;
begin
  select * into s from public.prize_settings();
  select least(greatest(coalesce(o.service_pct, 0), 0), 90) into v_service from public.organizations o where o.id = p_org;
  f := 100.0 / (100.0 - coalesce(v_service, 0));
  split := (select coalesce(array_agg(ceil(x * f * 100000000) / 100000000 order by i), '{}') from unnest(s.split) with ordinality as t(x, i));
  pct := greatest(ceil(s.pct * f * 100000000) / 100000000, (select coalesce(sum(x), 0) from unnest(split) as x));
end $$;
revoke all on function public.prize_settings_for_org(uuid) from public, anon, authenticated;
grant execute on function public.prize_settings_for_org(uuid) to service_role;

-- Una campaña que cambia de organización antes de publicarse toma las cifras de premios de la nueva (otro % de servicio).
create or replace function public.campaigns_prize_on_org_change()
returns trigger language plpgsql security definer set search_path = public as $$
declare s record;
begin
  if new.org_id is distinct from old.org_id and new.prizes_settled_at is null and old.prize_pool_pct is not null
     and new.status in ('draft', 'pending_review', 'pending_approval', 'approved') then
    select * into s from public.prize_settings_for_org(new.org_id);
    new.prize_pool_pct := s.pct;
    new.prize_split := s.split;
  end if;
  return new;
end $$;
revoke all on function public.campaigns_prize_on_org_change() from public, anon, authenticated;
grant execute on function public.campaigns_prize_on_org_change() to service_role;
drop trigger if exists campaigns_prize_on_org_change on public.campaigns;
create trigger campaigns_prize_on_org_change before update of org_id on public.campaigns
  for each row execute function public.campaigns_prize_on_org_change();

-- Campañas sin repartir: las cifras exactas de su organización. Las publicadas solo si lo libre cubre la diferencia
-- (son céntimos), como en 20261112100000.
do $$
declare r record; s record; v_free bigint;
begin
  for r in
    select c.id, c.org_id, c.status, c.budget_cents, c.prize_pool_pct from public.campaigns c
    where c.prize_pool_pct is not null and c.prize_pool_pct > 0 and c.prizes_settled_at is null
      and c.status not in ('finished', 'cancelled')
  loop
    select * into s from public.prize_settings_for_org(r.org_id);
    continue when s.pct = r.prize_pool_pct;
    if r.budget_cents is not null and s.pct > r.prize_pool_pct and r.status not in ('draft', 'pending_review', 'pending_approval', 'approved') then
      v_free := public.campaign_free_cents(r.id);
      continue when v_free < floor(r.budget_cents * s.pct / 100.0) - floor(r.budget_cents * r.prize_pool_pct / 100.0);
    end if;
    update public.campaigns set prize_pool_pct = s.pct, prize_split = s.split where id = r.id;
  end loop;
end $$;
