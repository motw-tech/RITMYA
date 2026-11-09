-- Denuncias de contenido o usuarios (App Store 1.2: las apps con contenido de usuarios deben permitir denunciarlo).
-- Un creador puede denunciar una campaña; un artista, a un creador. Las revisa el admin desde la bandeja.
-- Se escriben y se leen solo desde el servidor (service role), igual que el resto de acciones del panel.
create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid references auth.users (id) on delete set null,
  target_type text not null check (target_type in ('campaign', 'creator')),
  target_id uuid not null,
  reason text not null check (reason in ('spam', 'inapropiado', 'fraude', 'derechos', 'otro')),
  details text check (char_length(details) <= 1000),
  created_at timestamptz not null default now(),
  handled_at timestamptz,
  handled_by uuid references auth.users (id) on delete set null,
  resolution text check (char_length(resolution) <= 500)
);
create index if not exists reports_open_idx on public.reports (created_at) where handled_at is null;
-- Una denuncia abierta por persona y objeto: repetirla no duplica filas.
create unique index if not exists reports_one_open on public.reports (reporter_id, target_type, target_id) where handled_at is null;

alter table public.reports enable row level security;
revoke all on table public.reports from public, anon, authenticated;
grant select, insert, update, delete on table public.reports to service_role;

comment on table public.reports is 'Denuncias de campañas (por creadores) y de creadores (por artistas). App Store 1.2. Solo service role.';
