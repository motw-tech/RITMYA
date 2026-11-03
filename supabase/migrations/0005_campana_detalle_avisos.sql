-- Fase 5 · Página de campaña (portada en vídeo, material, reglas, plazos), baja de creadores y avisos/penalizaciones.
-- Aplicado en producción con execute_sql; se guarda aquí como referencia.
alter table public.campaigns add column if not exists cover_video_url text;
alter table public.campaigns add column if not exists material_url text;
alter table public.campaigns add column if not exists rules text;
alter table public.campaigns add column if not exists delivery_days integer not null default 7;
alter table public.campaigns add column if not exists max_videos_per_creator integer;
alter table public.campaign_applications add column if not exists deadline_at timestamptz;
alter table public.campaign_applications drop constraint if exists campaign_applications_status_check;
alter table public.campaign_applications add constraint campaign_applications_status_check
  check (status in ('requested', 'countered', 'accepted', 'rejected', 'withdrawn', 'removed'));
create table if not exists public.creator_strikes (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references public.creators(user_id) on delete cascade,
  campaign_id uuid references public.campaigns(id) on delete set null,
  kind text not null check (kind in ('warning', 'penalty')),
  reason text not null,
  amount_cents integer,
  earning_id uuid,
  issued_by uuid,
  issued_by_role text not null default 'admin' check (issued_by_role in ('admin', 'org')),
  created_at timestamptz not null default now()
);
create index if not exists creator_strikes_creator_idx on public.creator_strikes (creator_id, created_at desc);
alter table public.creator_strikes enable row level security;
create policy "strikes: own read" on public.creator_strikes for select using (creator_id = auth.uid() or public.is_admin());
create policy "strikes: org read" on public.creator_strikes for select using (exists (select 1 from public.campaigns c where c.id = campaign_id and public.is_org_member(c.org_id)));
create policy "strikes: admin write" on public.creator_strikes for all using (public.is_admin()) with check (public.is_admin());
-- Funciones security definer para que las políticas no se llamen entre sí (campaigns ↔ campaign_applications
-- producía "infinite recursion detected in policy" y nadie salvo el service role veía las campañas).
create or replace function public.has_application(p_campaign uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.campaign_applications a where a.campaign_id = p_campaign and a.creator_id = auth.uid());
$$;
create or replace function public.campaign_org(p_campaign uuid) returns uuid language sql stable security definer set search_path = public as $$
  select c.org_id from public.campaigns c where c.id = p_campaign;
$$;
-- Los creadores ven también las campañas en las que participan aunque estén pausadas o cerradas
drop policy if exists "campaigns: creators read own" on public.campaigns;
create policy "campaigns: creators read own" on public.campaigns for select using (public.has_application(id));
alter policy "applications: org read" on public.campaign_applications using (public.is_org_member(public.campaign_org(campaign_id)));
alter policy "videos: org read" on public.campaign_videos using (public.is_org_member(public.campaign_org(campaign_id)));
alter policy "strikes: org read" on public.creator_strikes using (campaign_id is not null and public.is_org_member(public.campaign_org(campaign_id)));
