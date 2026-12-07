-- El % de servicio se guarda en cada campaña (auditoría de Joan, 05/12/2026, AD10).
--
-- Todo se guarda en neto y el artista ve cada importe como neto ÷ (1 − %). Ese % era siempre el actual de la
-- organización, así que si Ritmya lo cambiaba, las campañas ya hechas pasaban a enseñar otras cifras (bolsa, precios,
-- informe) y lo que el artista escribía en una campaña abierta se convertía con el % nuevo. Ahora cada campaña guarda el
-- suyo, igual que ya guarda sus % de premios (prize_settings_for_org): se fija al crearla y, mientras no se publica,
-- sigue a la organización si la campaña cambia de organización.
--
-- El % es interno (no se enseña al artista ni al creador, 20261107150000_auditoria_0711.sql): va en una tabla aparte
-- que solo lee la service role, no en campaigns (que leen artistas y creadores).

create table if not exists public.campaign_service (
  campaign_id uuid primary key references public.campaigns(id) on delete cascade,
  service_pct numeric(7,4) not null check (service_pct >= 0 and service_pct < 100),
  updated_at timestamptz not null default now()
);
alter table public.campaign_service enable row level security;
revoke all on public.campaign_service from public, anon, authenticated;
grant select, insert, update, delete on public.campaign_service to service_role;

-- Campañas que ya existen: el % actual de su organización (lo que se les enseñaba hasta hoy).
insert into public.campaign_service (campaign_id, service_pct)
select c.id, least(greatest(coalesce(o.service_pct, 0), 0), 90)
from public.campaigns c join public.organizations o on o.id = c.org_id
on conflict (campaign_id) do nothing;

-- Al crear la campaña, o al cambiarla de organización antes de publicarla, toma el % de la organización.
create or replace function public.campaigns_service_snapshot()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT'
     or (new.org_id is distinct from old.org_id and new.status in ('draft', 'pending_review', 'pending_approval', 'approved')) then
    insert into public.campaign_service (campaign_id, service_pct)
    select new.id, least(greatest(coalesce(o.service_pct, 0), 0), 90) from public.organizations o where o.id = new.org_id
    on conflict (campaign_id) do update set service_pct = excluded.service_pct, updated_at = now();
  end if;
  return null;
end $$;
revoke all on function public.campaigns_service_snapshot() from public, anon, authenticated;
grant execute on function public.campaigns_service_snapshot() to service_role;

drop trigger if exists campaigns_service_snapshot on public.campaigns;
create trigger campaigns_service_snapshot after insert or update of org_id on public.campaigns
  for each row execute function public.campaigns_service_snapshot();

-- % de una campaña (el suyo; sin fila, el de su organización).
create or replace function public.campaign_service_pct(p_campaign uuid)
returns numeric language sql stable security definer set search_path = public as $$
  select least(greatest(coalesce(s.service_pct, o.service_pct, 0), 0), 90)
  from public.campaigns c
  join public.organizations o on o.id = c.org_id
  left join public.campaign_service s on s.campaign_id = c.id
  where c.id = p_campaign
$$;
revoke all on function public.campaign_service_pct(uuid) from public, anon, authenticated;
grant execute on function public.campaign_service_pct(uuid) to service_role;

-- Importe neto de una campaña como lo ve el artista: neto ÷ (1 − %).
create or replace function public.campaign_gross_cents(p_campaign uuid, p_net bigint)
returns bigint language sql stable security definer set search_path = public as $$
  select case when p_net is null then null
              else round(p_net * 100.0 / (100 - coalesce(public.campaign_service_pct(p_campaign), 0)))::bigint end
$$;
revoke all on function public.campaign_gross_cents(uuid, bigint) from public, anon, authenticated;
grant execute on function public.campaign_gross_cents(uuid, bigint) to service_role;

-- ---------- Avisos al artista con el % de la campaña ----------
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

-- «Pide X por vídeo» / «Entra en … a X por vídeo».
select pg_temp.patch_fn('public.applications_notify_org()'::regprocedure,
$old$public.org_gross_cents(c.org_id, $old$,
$new$public.campaign_gross_cents(c.id, $new$);

-- «Bolsa ampliada en X».
select pg_temp.patch_fn('public.apply_budget_requests(uuid, uuid, uuid, boolean)'::regprocedure,
$old$public.fmt_eur(round(r.amount_cents * 100.0 / (100 - least(greatest(coalesce((select service_pct from public.organizations where id = p_org), 0), 0), 90)))::bigint)$old$,
$new$public.fmt_eur(public.campaign_gross_cents(r.campaign_id, r.amount_cents))$new$);

-- ---------- Premios con el % de la campaña ----------
-- Los premios son el 5 % del total (con tope) y se guardan como % de la bolsa neta, que depende del % de servicio.
-- Al ampliar o cambiar la bolsa de una campaña ya publicada se recalculaban con el % actual de la organización; ahora
-- con el de la campaña (el de la organización nueva si un borrador cambia de organización, como campaigns_service_snapshot).
create or replace function public.prize_settings_for_service(p_service numeric, p_budget bigint, out pct numeric, out split numeric[])
language plpgsql stable security definer set search_path = public as $$
declare s record; f numeric; v_cap numeric; v_capped numeric; v_split numeric[];
begin
  select * into s from public.prize_settings();
  f := 100.0 / (100.0 - least(greatest(coalesce(p_service, 0), 0), 90));
  split := (select coalesce(array_agg(ceil(x * f * 100000000) / 100000000 order by i), '{}') from unnest(s.split) with ordinality as t(x, i));
  pct := greatest(ceil(s.pct * f * 100000000) / 100000000, (select coalesce(sum(x), 0) from unnest(split) as x));
  v_cap := greatest(0, public.commission_pct('prize_pool_max_eur', 150)) * 100;
  if v_cap > 0 and coalesce(p_budget, 0) > 0 and pct > 0 and p_budget * pct / 100.0 > v_cap then
    v_capped := ceil(v_cap * 100.0 / p_budget * 100000000) / 100000000;
    f := v_capped / pct;
    v_split := split;
    split := (select coalesce(array_agg(ceil(x * f * 100000000) / 100000000 order by i), '{}') from unnest(v_split) with ordinality as t(x, i));
    pct := greatest(v_capped, (select coalesce(sum(x), 0) from unnest(split) as x));
  end if;
end $$;
revoke all on function public.prize_settings_for_service(numeric, bigint) from public, anon, authenticated;
grant execute on function public.prize_settings_for_service(numeric, bigint) to service_role;

select pg_temp.patch_fn('public.campaigns_prize_on_change()'::regprocedure,
$old$select * into s from public.prize_settings_for_campaign(new.org_id, new.budget_cents);$old$,
$new$select * into s from public.prize_settings_for_service(
      case when new.org_id is distinct from old.org_id and new.status in ('draft', 'pending_review', 'pending_approval', 'approved')
           then (select o.service_pct from public.organizations o where o.id = new.org_id)
           else public.campaign_service_pct(new.id) end,
      new.budget_cents);$new$);

select pg_temp.patch_fn('public.admin_set_campaign_budget(uuid, uuid, integer)'::regprocedure,
$old$public.prize_settings_for_campaign(c.org_id, p_budget) s;$old$,
$new$public.prize_settings_for_service(public.campaign_service_pct(c.id), p_budget) s;$new$);
