-- Precios y comisiones definitivos (12/11/2026, docs/precios-y-comisiones.md):
--  · Presupuesto: Ritmya se queda el 20 % del total que pone el artista (organizations.service_pct = 20, «% del total»,
--    como se descuenta al ingresar). 1.000 € → 200 € Ritmya, 800 € de campaña (budget_cents), de los que el 5 % del
--    total (50 €) son premios y 750 € quedan libres para vídeos.
--  · Precios por vídeo: el artista ve el del creador + 20 % (propone 100 € → 120 €). Lo calcula la app (toOrgPrice);
--    aquí, org_gross_cents, que solo se usa para los precios de los avisos de propuestas.
--  · Creador: 10 % de comisión al cobrar cada vídeo (creator_fee_pct, sin cambios).
-- Sustituye al 16,6667 % de 20261111110000_comision_creador_servicio.

-- 1. Servicio: 20 % del total.
alter table public.organizations alter column service_pct set default 20;
update public.organizations set service_pct = 20 where service_pct = 16.6667;
update public.config set value = value || '{"artist_pct": 20}'::jsonb, updated_at = now() where key = 'commissions';

-- 2. Precio por vídeo en los avisos al artista: el del creador + su % de servicio.
create or replace function public.org_gross_cents(p_org uuid, p_net bigint)
returns bigint language sql stable set search_path = public as $$
  select case when p_net is null then null
              else round(p_net * (100 + least(greatest(coalesce((select service_pct from public.organizations where id = p_org), 0), 0), 90)) / 100.0)::bigint end
$$;
revoke all on function public.org_gross_cents(uuid, bigint) from public, anon, authenticated;
grant execute on function public.org_gross_cents(uuid, bigint) to service_role;

-- 3. Premios: el 5 % del total con el 20 % (6,25 % de la campaña). Las campañas sin repartir que se quedaron en el 6 %
--    (con el 16,6667 %) suben si su libre lo cubre; si no, se quedan como estaban.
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
