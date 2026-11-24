-- Pendientes de la app (especificación de RITMYA del 20/11/2026), 24/11/2026.
--
--  1. Instrucciones por formato: cada formato de la campaña tiene sus instrucciones y su vídeo de ejemplo
--     (campaigns.format_briefs = {"dance": {"brief": "…", "video_url": "…"}, …}). El brief general sigue en `brief`.
--  2. Quién puede participar: campaigns.target_gender ('any' | 'male' | 'female') y campaigns.target_cities (vacío =
--     toda España). Se aplica al listar campañas y al proponer (en la app y en la web).
--  3. Boost code (Spark Ads): el artista lo pide sobre un vídeo aprobado y el creador lo pega
--     (campaign_videos.boost_requested_at / boost_requested_by / boost_code / boost_sent_at).
--  4. Ampliar con fecha: la ampliación puede alargar el fin de la campaña +7 o +14 días
--     (campaign_budget_requests.extend_days). Si la ampliación queda pendiente, la fecha se alarga al aplicarla.

-- ---------- 1 y 2. Campañas ----------
alter table public.campaigns add column if not exists format_briefs jsonb not null default '{}'::jsonb;
alter table public.campaigns drop constraint if exists campaigns_format_briefs_object;
alter table public.campaigns add constraint campaigns_format_briefs_object check (jsonb_typeof(format_briefs) = 'object');

alter table public.campaigns add column if not exists target_gender text not null default 'any';
alter table public.campaigns drop constraint if exists campaigns_target_gender;
alter table public.campaigns add constraint campaigns_target_gender check (target_gender in ('any', 'male', 'female'));

alter table public.campaigns add column if not exists target_cities text[] not null default '{}';
alter table public.campaigns drop constraint if exists campaigns_target_cities;
alter table public.campaigns add constraint campaigns_target_cities check (cardinality(target_cities) <= 20);

-- ---------- 3. Boost code ----------
alter table public.campaign_videos add column if not exists boost_requested_at timestamptz;
alter table public.campaign_videos add column if not exists boost_requested_by uuid references public.profiles(id) on delete set null;
alter table public.campaign_videos add column if not exists boost_code text;
alter table public.campaign_videos add column if not exists boost_sent_at timestamptz;
alter table public.campaign_videos drop constraint if exists campaign_videos_boost;
alter table public.campaign_videos add constraint campaign_videos_boost check (
  (boost_code is null or (boost_requested_at is not null and boost_sent_at is not null and char_length(boost_code) between 4 and 300))
);
create index if not exists campaign_videos_boost_pending_idx on public.campaign_videos (creator_id) where boost_requested_at is not null and boost_code is null;

-- ---------- 4. Ampliar con fecha ----------
alter table public.campaign_budget_requests add column if not exists extend_days int not null default 0;
alter table public.campaign_budget_requests drop constraint if exists campaign_budget_requests_extend_days;
alter table public.campaign_budget_requests add constraint campaign_budget_requests_extend_days check (extend_days in (0, 7, 14));

-- Una ampliación pendiente que se aplica (ingreso registrado, apply_budget_requests) alarga también el fin. Las que se
-- aplican al momento (extend_campaign_budget con saldo) alargan la fecha desde la aplicación, que sí sabe los días.
create or replace function public.campaign_budget_requests_extend_end() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'applied' and old.status is distinct from 'applied' and new.extend_days > 0 then
    update public.campaigns set end_date = end_date + new.extend_days
    where id = new.campaign_id and end_date is not null and status in ('approved', 'active', 'paused');
  end if;
  return new;
end;
$$;
revoke all on function public.campaign_budget_requests_extend_end() from public, anon, authenticated;

drop trigger if exists campaign_budget_requests_extend_end on public.campaign_budget_requests;
create trigger campaign_budget_requests_extend_end after update of status on public.campaign_budget_requests
  for each row execute function public.campaign_budget_requests_extend_end();
