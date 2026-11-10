-- Ritmya · migraciones del 10/11/2026 para el SQL editor de Supabase (producción).
-- 1) 20261110120000_creadores_de_baja.sql  2) 20261110130000_premios_sobre_total.sql
-- Todo en una transacción: si algo falla, no se aplica nada. Se puede ejecutar más de una vez.
begin;

-- Creadores dados de baja (cuenta anonimizada porque tenía historial de pagos): ya no salen en la lista del admin
-- (10/11/2026), solo en su propio filtro «De baja» (p_status = 'deleted'). Se conservan por la contabilidad.
create or replace function public.admin_creator_search(p_q text, p_status text, p_limit integer, p_offset integer)
returns table (user_id uuid, total bigint)
language sql stable security definer set search_path = public, auth as $$
  with q as (select nullif(trim(coalesce(p_q, '')), '') as t),
  hits as (
    select c.user_id, c.updated_at
    from public.creators c
    left join auth.users u on u.id = c.user_id
    left join public.profiles p on p.id = c.user_id
    cross join q
    where (case when p_status = 'deleted'
                then coalesce(u.email, '') like 'baja-%@usuarios.viralizamos.invalid'
                else coalesce(u.email, '') not like 'baja-%@usuarios.viralizamos.invalid'
                     and (p_status is null or p_status = 'all' or c.review_status::text = p_status)
           end)
      and (q.t is null
           or c.display_name ilike '%' || q.t || '%'
           or u.email ilike '%' || q.t || '%'
           or upper(coalesce(p.country, '')) = upper(q.t)
           or upper(c.audience_country) = upper(q.t)
           or exists (select 1 from public.creator_accounts a where a.creator_id = c.user_id and a.handle ilike '%' || ltrim(q.t, '@') || '%'))
  )
  select h.user_id, count(*) over () as total
  from hits h
  order by h.updated_at desc, h.user_id
  limit greatest(1, least(coalesce(p_limit, 50), 200)) offset greatest(0, coalesce(p_offset, 0));
$$;
revoke all on function public.admin_creator_search(text, text, integer, integer) from public, anon, authenticated;
grant execute on function public.admin_creator_search(text, text, integer, integer) to service_role;

-- Bolsa de premios sobre el total de la campaña (10/11/2026): el 5 % es del presupuesto que paga el artista, con
-- nuestro servicio dentro (campaña de 1.000 € → 200 € de servicio, 800 € de bolsa y 50 € de premios), no del neto.
-- La bolsa se guarda en neto (budget_cents), así que cada campaña guarda su % ya pasado a neto:
--   % sobre el neto = % de Parámetros × 100 / (100 − servicio de su organización)   (5 % al 20 % → 6,25 %).
-- Igual el reparto por puesto (2,5 / 1,5 / 1 → 3,125 / 1,875 / 1,25). El resto (reserva, cierre, ranking) no cambia.

-- 1. Cuatro decimales: 3,125 % no cabe en numeric(5,2).
alter table public.campaigns alter column prize_pool_pct type numeric(7,4);
alter table public.campaigns alter column prize_split type numeric(7,4)[];
alter table public.campaign_prizes alter column pct type numeric(7,4);

-- 2. Cifras de premios de una organización, en % del neto. Truncadas: el reparto nunca suma más que el total.
create or replace function public.prize_settings_for_org(p_org uuid, out pct numeric, out split numeric[])
language plpgsql stable security definer set search_path = public as $$
declare s record; f numeric; v_service numeric;
begin
  select * into s from public.prize_settings();
  select least(greatest(coalesce(o.service_pct, 0), 0), 90) into v_service from public.organizations o where o.id = p_org;
  f := 100.0 / (100.0 - coalesce(v_service, 0));
  pct := trunc(s.pct * f, 4);
  split := (select coalesce(array_agg(trunc(x * f, 4) order by i), '{}') from unnest(s.split) with ordinality as t(x, i));
end $$;
revoke all on function public.prize_settings_for_org(uuid) from public, anon, authenticated;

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
    select * into s from public.prize_settings_for_org(new.org_id);
    new.prize_pool_pct := s.pct;
    new.prize_split := s.split;
  else
    new.prize_pool_pct := null;
    new.prize_split := null;
  end if;
  return new;
end $$;

-- 3. Campañas con premios sin repartir: pasan al 5 % del total. Las ya publicadas, solo si su libre cubre la reserva
-- nueva (como en la 20261105190400); si no, se quedan como estaban.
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
      v_free := r.budget_cents - public.campaign_spent(r.id) - public.campaign_committed(r.id)
                - (select coalesce(sum(a.agreed_cents), 0) from public.campaign_videos v
                     join public.campaign_applications a on a.id = v.application_id
                    where v.campaign_id = r.id and v.status = 'submitted' and a.status = 'accepted');
      -- campaign_committed ya cuenta la reserva actual: solo hace falta la diferencia.
      continue when v_free < floor(r.budget_cents * s.pct / 100.0) - floor(r.budget_cents * r.prize_pool_pct / 100.0);
    end if;
    update public.campaigns set prize_pool_pct = s.pct, prize_split = s.split where id = r.id;
  end loop;
end $$;

commit;
