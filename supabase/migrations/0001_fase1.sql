-- =====================================================================
-- Viralizamos · Fase 1 · Esquema inicial
-- Ejecutar en Supabase → SQL Editor (pegar entero y Run).
-- =====================================================================

create extension if not exists "pgcrypto";

-- ---------- Tipos ----------
do $$ begin
  create type user_role as enum ('creator', 'artist', 'admin');
exception when duplicate_object then null; end $$;

do $$ begin
  create type account_status as enum ('active', 'suspended');
exception when duplicate_object then null; end $$;

do $$ begin
  create type review_status as enum ('incomplete', 'pending', 'approved', 'rejected', 'suspended');
exception when duplicate_object then null; end $$;

do $$ begin
  create type platform as enum ('tiktok', 'instagram', 'youtube');
exception when duplicate_object then null; end $$;

do $$ begin
  create type artist_type as enum ('independent', 'manager', 'label', 'brand');
exception when duplicate_object then null; end $$;

-- ---------- Perfiles (uno por usuario de auth) ----------
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  role user_role not null default 'creator',
  full_name text,
  country text default 'ES',
  locale text default 'es',
  status account_status not null default 'active',
  suspended_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------- Creadores ----------
create table if not exists public.creators (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  display_name text,
  niches text[] not null default '{}',
  content_language text default 'es',
  accepts_ugc boolean not null default true,
  suggested_price_cents integer,
  price_cents integer,
  metrics_verified boolean not null default false,
  review_status review_status not null default 'incomplete',
  review_note text,
  internal_rating smallint check (internal_rating between 1 and 5),
  internal_note text,
  portfolio_urls text[] not null default '{}',
  onboarding_step smallint not null default 1,
  fiscal jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------- Cuentas sociales del creador ----------
create table if not exists public.creator_accounts (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references public.creators (user_id) on delete cascade,
  platform platform not null,
  handle text not null,
  url text,
  followers integer,
  videos_30d integer,
  median_views_30d integer,
  mean_views_30d integer,
  measured_at timestamptz,
  verified boolean not null default false,
  raw jsonb,
  created_at timestamptz not null default now(),
  unique (creator_id, platform)
);

-- ---------- Historial de mediciones ----------
create table if not exists public.creator_metrics_history (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.creator_accounts (id) on delete cascade,
  measured_at timestamptz not null default now(),
  followers integer,
  videos_30d integer,
  median_views_30d integer,
  mean_views_30d integer,
  suggested_price_cents integer,
  raw jsonb
);

-- ---------- Artistas, managers, sellos, marcas ----------
create table if not exists public.artists (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  artist_name text,
  type artist_type not null default 'independent',
  spotify_url text,
  instagram_url text,
  tiktok_url text,
  fiscal_name text,
  fiscal_id text,
  fiscal_address text,
  balance_cents integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------- Configuración editable desde el admin ----------
create table if not exists public.config (
  key text primary key,
  value jsonb not null,
  description text,
  updated_at timestamptz not null default now()
);

insert into public.config (key, value, description) values
  ('pricing', '{"cpm_eur": 5, "min_eur": 30, "max_eur": 1500, "round_to_eur": 5, "min_videos": 8, "creator_min_pct": 50, "creator_max_pct": 200}', 'Parámetros del precio sugerido por vídeo'),
  ('commissions', '{"artist_pct": 20, "creator_pct": 0, "fixed_pool_pct": 80, "bonus_pool_pct": 20, "bonus_multiplier": 2, "bonus_pct_of_price": 30}', 'Comisiones y bolsas'),
  ('public.home_stats', '{"creators": 0, "videos": 0, "views": 0}', 'Cifras de la home'),
  ('public.brands', '[]', 'Logos/nombres de artistas y sellos con los que se ha trabajado'),
  ('public.faq', '[]', 'Preguntas frecuentes de la home'),
  ('public.cases', '[]', 'Casos de éxito: [{artist, song, creators, videos, views, cpm_eur, note}]')
on conflict (key) do nothing;

-- ---------- Registro de actividad ----------
create table if not exists public.activity_log (
  id bigserial primary key,
  actor_id uuid references public.profiles (id) on delete set null,
  action text not null,
  object_type text,
  object_id text,
  details jsonb,
  created_at timestamptz not null default now()
);

-- ---------- updated_at automático ----------
create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

drop trigger if exists profiles_updated_at on public.profiles;
create trigger profiles_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();
drop trigger if exists creators_updated_at on public.creators;
create trigger creators_updated_at before update on public.creators
  for each row execute function public.set_updated_at();
drop trigger if exists artists_updated_at on public.artists;
create trigger artists_updated_at before update on public.artists
  for each row execute function public.set_updated_at();

-- ---------- Crear perfil al registrarse ----------
-- El rol llega en los metadatos del registro (role: 'creator' | 'artist').
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_role user_role := 'creator';
begin
  if (new.raw_user_meta_data ->> 'role') in ('creator', 'artist') then
    v_role := (new.raw_user_meta_data ->> 'role')::user_role;
  end if;

  insert into public.profiles (id, role, full_name)
  values (new.id, v_role, coalesce(new.raw_user_meta_data ->> 'full_name', split_part(new.email, '@', 1)))
  on conflict (id) do nothing;

  if v_role = 'creator' then
    insert into public.creators (user_id, display_name)
    values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name', split_part(new.email, '@', 1)))
    on conflict (user_id) do nothing;
  elsif v_role = 'artist' then
    insert into public.artists (user_id, artist_name)
    values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name', split_part(new.email, '@', 1)))
    on conflict (user_id) do nothing;
  end if;

  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------- Helpers de autorización ----------
create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role = 'admin' and p.status = 'active'
  );
$$;

create or replace function public.my_role()
returns user_role language sql stable security definer set search_path = public as $$
  select p.role from public.profiles p where p.id = auth.uid();
$$;

-- ---------- RLS ----------
alter table public.profiles enable row level security;
alter table public.creators enable row level security;
alter table public.creator_accounts enable row level security;
alter table public.creator_metrics_history enable row level security;
alter table public.artists enable row level security;
alter table public.config enable row level security;
alter table public.activity_log enable row level security;

-- profiles
drop policy if exists "profiles: own read" on public.profiles;
create policy "profiles: own read" on public.profiles for select
  using (id = auth.uid() or public.is_admin());
drop policy if exists "profiles: own update" on public.profiles;
create policy "profiles: own update" on public.profiles for update
  using (id = auth.uid() or public.is_admin())
  with check (id = auth.uid() or public.is_admin());

-- creators
drop policy if exists "creators: own or admin read" on public.creators;
create policy "creators: own or admin read" on public.creators for select
  using (user_id = auth.uid() or public.is_admin()
         or (public.my_role() = 'artist' and review_status = 'approved'));
drop policy if exists "creators: own update" on public.creators;
create policy "creators: own update" on public.creators for update
  using (user_id = auth.uid() or public.is_admin())
  with check (user_id = auth.uid() or public.is_admin());
drop policy if exists "creators: own insert" on public.creators;
create policy "creators: own insert" on public.creators for insert
  with check (user_id = auth.uid() or public.is_admin());

-- creator_accounts
drop policy if exists "accounts: own or admin" on public.creator_accounts;
create policy "accounts: own or admin" on public.creator_accounts for all
  using (creator_id = auth.uid() or public.is_admin())
  with check (creator_id = auth.uid() or public.is_admin());
drop policy if exists "accounts: artists read approved" on public.creator_accounts;
create policy "accounts: artists read approved" on public.creator_accounts for select
  using (public.my_role() = 'artist' and exists (
    select 1 from public.creators c where c.user_id = creator_id and c.review_status = 'approved'));

-- metrics history
drop policy if exists "metrics: own or admin read" on public.creator_metrics_history;
create policy "metrics: own or admin read" on public.creator_metrics_history for select
  using (public.is_admin() or exists (
    select 1 from public.creator_accounts a where a.id = account_id and a.creator_id = auth.uid()));

-- artists
drop policy if exists "artists: own or admin" on public.artists;
create policy "artists: own or admin" on public.artists for all
  using (user_id = auth.uid() or public.is_admin())
  with check (user_id = auth.uid() or public.is_admin());

-- config: las claves "public.*" las lee cualquiera; el resto solo admin
drop policy if exists "config: public read" on public.config;
create policy "config: public read" on public.config for select
  using (key like 'public.%' or public.is_admin() or auth.uid() is not null);
drop policy if exists "config: admin write" on public.config;
create policy "config: admin write" on public.config for all
  using (public.is_admin()) with check (public.is_admin());

-- activity log: solo admin
drop policy if exists "log: admin" on public.activity_log;
create policy "log: admin" on public.activity_log for all
  using (public.is_admin()) with check (public.is_admin());

-- ---------- Almacenamiento (borradores de vídeo, portfolio) ----------
insert into storage.buckets (id, name, public)
values ('portfolio', 'portfolio', true)
on conflict (id) do nothing;

drop policy if exists "portfolio: public read" on storage.objects;
create policy "portfolio: public read" on storage.objects for select
  using (bucket_id = 'portfolio');
drop policy if exists "portfolio: own write" on storage.objects;
create policy "portfolio: own write" on storage.objects for insert
  with check (bucket_id = 'portfolio' and auth.uid()::text = (storage.foldername(name))[1]);
drop policy if exists "portfolio: own delete" on storage.objects;
create policy "portfolio: own delete" on storage.objects for delete
  using (bucket_id = 'portfolio' and auth.uid()::text = (storage.foldername(name))[1]);


-- ---------- Mensajes del formulario de contacto ----------
create table if not exists public.contact_messages (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  email text not null,
  kind text not null default 'otro',
  message text not null,
  handled boolean not null default false,
  created_at timestamptz not null default now()
);
alter table public.contact_messages enable row level security;
drop policy if exists "contact: admin" on public.contact_messages;
create policy "contact: admin" on public.contact_messages for all
  using (public.is_admin()) with check (public.is_admin());
-- El formulario público inserta con la clave service_role desde el servidor.

-- ---------- Índices ----------
create index if not exists creators_review_status_idx on public.creators (review_status);
create index if not exists creator_accounts_creator_idx on public.creator_accounts (creator_id);
create index if not exists activity_log_created_idx on public.activity_log (created_at desc);

-- =====================================================================
-- Para convertir un usuario en admin (después de que se registre):
--   update public.profiles set role = 'admin' where id = (select id from auth.users where email = 'tu@email.com');
-- La app también lo hace sola para los emails de ADMIN_EMAILS en el primer inicio de sesión.
-- =====================================================================

-- ---------- Audiencia (añadido 2026-11-02) ----------
alter table public.creators add column if not exists audience_country text not null default 'ES';
alter table public.creators add column if not exists audience_factor numeric(4,2) not null default 1.00;
