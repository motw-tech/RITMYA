-- Fase 3 · Organizaciones (artista / sello / distribuidora / manager / marca) con equipo, y campañas.
-- Aplicado en producción con execute_sql; se guarda aquí como referencia.

create table if not exists public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  type text not null default 'artist' check (type in ('artist', 'label', 'distributor', 'manager', 'brand')),
  spotify_url text,
  instagram_url text,
  tiktok_url text,
  website text,
  contact_email text,
  contact_phone text,
  fiscal_name text,
  fiscal_id text,
  fiscal_address text,
  internal_note text,
  balance_cents integer not null default 0,
  status text not null default 'active' check (status in ('active', 'paused')),
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.organization_members (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid references auth.users(id) on delete cascade,
  email text not null,
  full_name text,
  role text not null default 'member' check (role in ('owner', 'member')),
  status text not null default 'invited' check (status in ('invited', 'active', 'removed')),
  invited_by uuid,
  invited_at timestamptz not null default now(),
  joined_at timestamptz,
  unique (org_id, email)
);
create index if not exists org_members_user_idx on public.organization_members (user_id);

create table if not exists public.campaigns (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  name text not null,
  artist_name text,
  song_title text,
  sound_url text,
  cover_url text,
  brief text,
  budget_cents integer,
  price_per_video_cents integer,
  max_creators integer,
  start_date date,
  end_date date,
  status text not null default 'pending_approval' check (status in ('draft', 'pending_approval', 'approved', 'active', 'paused', 'finished', 'cancelled')),
  org_note text,
  org_decided_by uuid,
  org_decided_at timestamptz,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists campaigns_org_idx on public.campaigns (org_id, created_at desc);

create table if not exists public.campaign_applications (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  creator_id uuid not null references public.creators(user_id) on delete cascade,
  status text not null default 'requested' check (status in ('requested', 'accepted', 'rejected', 'withdrawn')),
  message text,
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  unique (campaign_id, creator_id)
);

-- ---------- Helpers ----------
create or replace function public.is_org_member(p_org uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.organization_members m
    where m.org_id = p_org and m.user_id = auth.uid() and m.status = 'active'
  );
$$;

-- ---------- RLS ----------
alter table public.organizations enable row level security;
alter table public.organization_members enable row level security;
alter table public.campaigns enable row level security;
alter table public.campaign_applications enable row level security;

drop policy if exists "orgs: members read" on public.organizations;
create policy "orgs: members read" on public.organizations for select
  using (public.is_org_member(id) or public.is_admin());
drop policy if exists "orgs: admin write" on public.organizations;
create policy "orgs: admin write" on public.organizations for all
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists "org members: members read" on public.organization_members;
create policy "org members: members read" on public.organization_members for select
  using (public.is_org_member(org_id) or user_id = auth.uid() or public.is_admin());
drop policy if exists "org members: admin write" on public.organization_members;
create policy "org members: admin write" on public.organization_members for all
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists "campaigns: org read" on public.campaigns;
create policy "campaigns: org read" on public.campaigns for select
  using (public.is_org_member(org_id) or public.is_admin());
drop policy if exists "campaigns: creators read open" on public.campaigns;
create policy "campaigns: creators read open" on public.campaigns for select
  using (status in ('approved', 'active') and public.my_role() = 'creator');
drop policy if exists "campaigns: admin write" on public.campaigns;
create policy "campaigns: admin write" on public.campaigns for all
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists "applications: own" on public.campaign_applications;
create policy "applications: own" on public.campaign_applications for all
  using (creator_id = auth.uid() or public.is_admin())
  with check (creator_id = auth.uid() or public.is_admin());
drop policy if exists "applications: org read" on public.campaign_applications;
create policy "applications: org read" on public.campaign_applications for select
  using (exists (select 1 from public.campaigns c where c.id = campaign_id and public.is_org_member(c.org_id)));

-- ---------- Migración de artistas sueltos a organizaciones ----------
insert into public.organizations (id, name, type, spotify_url, instagram_url, tiktok_url, fiscal_name, fiscal_id, fiscal_address, balance_cents, created_at)
select gen_random_uuid(), coalesce(a.artist_name, 'Artista'),
  case a.type when 'label' then 'label' when 'manager' then 'manager' when 'brand' then 'brand' else 'artist' end,
  a.spotify_url, a.instagram_url, a.tiktok_url, a.fiscal_name, a.fiscal_id, a.fiscal_address, a.balance_cents, a.created_at
from public.artists a
where not exists (select 1 from public.organization_members m where m.user_id = a.user_id);

insert into public.organization_members (org_id, user_id, email, full_name, role, status, joined_at)
select o.id, a.user_id, u.email, a.artist_name, 'owner', 'active', now()
from public.artists a
join auth.users u on u.id = a.user_id
join public.organizations o on o.name = coalesce(a.artist_name, 'Artista') and o.created_at = a.created_at
where not exists (select 1 from public.organization_members m where m.user_id = a.user_id);
