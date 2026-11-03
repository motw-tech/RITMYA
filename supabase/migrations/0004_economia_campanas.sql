-- Fase 4 · Economía de campañas: bolsa, propuestas/contraofertas, comisiones por campaña,
-- vídeos con aprobación, saldo de organizaciones con movimientos y facturas a organizaciones.
-- Aplicado en producción con execute_sql; se guarda aquí como referencia.

-- Comisiones por campaña (por defecto las globales de config.commissions)
alter table public.campaigns add column if not exists platform_pct numeric(5,2) not null default 20;
alter table public.campaigns add column if not exists creator_pct numeric(5,2) not null default 10;
-- Orientación para los creadores (no la fija el artista)
alter table public.campaigns add column if not exists suggested_min_cents integer;
alter table public.campaigns add column if not exists suggested_max_cents integer;

-- Propuesta de precio del creador y negociación
alter table public.campaign_applications add column if not exists proposed_cents integer;
alter table public.campaign_applications add column if not exists counter_cents integer;
alter table public.campaign_applications add column if not exists agreed_cents integer;
alter table public.campaign_applications add column if not exists counter_note text;
alter table public.campaign_applications add column if not exists decided_by uuid;
alter table public.campaign_applications drop constraint if exists campaign_applications_status_check;
alter table public.campaign_applications add constraint campaign_applications_status_check
  check (status in ('requested', 'countered', 'accepted', 'rejected', 'withdrawn'));

-- Vídeos de campaña
create table if not exists public.campaign_videos (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  creator_id uuid not null references public.creators(user_id) on delete cascade,
  application_id uuid references public.campaign_applications(id) on delete set null,
  video_url text,
  file_path text,
  caption text,
  status text not null default 'submitted' check (status in ('submitted', 'approved', 'changes_requested', 'rejected')),
  org_comment text,
  decided_by uuid,
  decided_at timestamptz,
  price_cents integer,
  creator_pct numeric(5,2),
  platform_pct numeric(5,2),
  earning_id uuid,
  views integer,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists campaign_videos_campaign_idx on public.campaign_videos (campaign_id, created_at desc);
create index if not exists campaign_videos_creator_idx on public.campaign_videos (creator_id, created_at desc);

-- Movimientos de saldo de organizaciones
create table if not exists public.org_transactions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  kind text not null check (kind in ('deposit', 'charge', 'refund', 'adjustment')),
  amount_cents integer not null,
  reason text,
  campaign_id uuid references public.campaigns(id) on delete set null,
  video_id uuid references public.campaign_videos(id) on delete set null,
  created_by uuid,
  created_at timestamptz not null default now()
);
create index if not exists org_transactions_org_idx on public.org_transactions (org_id, created_at desc);

-- Facturas que Viralizamos emite a organizaciones
create table if not exists public.org_invoices (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  number text not null,
  concept text,
  amount_cents integer not null,
  file_path text not null,
  issued_at date not null default current_date,
  status text not null default 'pending' check (status in ('pending', 'paid')),
  created_by uuid,
  created_at timestamptz not null default now()
);
create index if not exists org_invoices_org_idx on public.org_invoices (org_id, issued_at desc);

-- Referencia al motivo en movimientos de creador
alter table public.earnings add column if not exists video_id uuid references public.campaign_videos(id) on delete set null;

-- ---------- RLS ----------
alter table public.campaign_videos enable row level security;
alter table public.org_transactions enable row level security;
alter table public.org_invoices enable row level security;

drop policy if exists "videos: creator own" on public.campaign_videos;
create policy "videos: creator own" on public.campaign_videos for all
  using (creator_id = auth.uid() or public.is_admin())
  with check (creator_id = auth.uid() or public.is_admin());
drop policy if exists "videos: org read" on public.campaign_videos;
create policy "videos: org read" on public.campaign_videos for select
  using (exists (select 1 from public.campaigns c where c.id = campaign_id and public.is_org_member(c.org_id)));

drop policy if exists "org tx: members read" on public.org_transactions;
create policy "org tx: members read" on public.org_transactions for select
  using (public.is_org_member(org_id) or public.is_admin());
drop policy if exists "org tx: admin write" on public.org_transactions;
create policy "org tx: admin write" on public.org_transactions for all
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists "org invoices: members read" on public.org_invoices;
create policy "org invoices: members read" on public.org_invoices for select
  using (public.is_org_member(org_id) or public.is_admin());
drop policy if exists "org invoices: admin write" on public.org_invoices;
create policy "org invoices: admin write" on public.org_invoices for all
  using (public.is_admin()) with check (public.is_admin());

-- Los admins pueden subir a cualquier carpeta del bucket privado (facturas a organizaciones)
drop policy if exists "privado: admin write" on storage.objects;
create policy "privado: admin write" on storage.objects for insert
  with check (bucket_id = 'privado' and public.is_admin());

-- Los miembros de una organización pueden leer sus archivos (orgs/<org_id>/...)
drop policy if exists "privado: org read" on storage.objects;
create policy "privado: org read" on storage.objects for select
  using (bucket_id = 'privado' and (storage.foldername(name))[1] = 'orgs' and public.is_org_member(((storage.foldername(name))[2])::uuid));
