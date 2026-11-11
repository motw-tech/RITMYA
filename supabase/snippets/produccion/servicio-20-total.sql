-- Ritmya · precios y comisiones del 12/11/2026 (docs/precios-y-comisiones.md). SQL editor de Supabase (producción).
-- Pegar DESPUÉS de desplegar la PR. Se puede ejecutar más de una vez.
begin;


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

commit;
