-- Captación: creadores semilla (10/11/2026). El admin añade usuarios de TikTok y el agente explora a quién siguen,
-- a quién mencionan y los vídeos relacionados con los suyos para encontrar creadores parecidos; sus hashtags más
-- usados pasan a ser búsquedas. Los contactos que se registran se convierten en semilla (bola de nieve).

create table if not exists public.outreach_seeds (
  id uuid primary key default gen_random_uuid(),
  platform text not null default 'tiktok' check (platform in ('tiktok')),
  handle text not null check (length(handle) between 1 and 80),
  display_name text check (display_name is null or length(display_name) <= 160),
  followers integer check (followers is null or followers >= 0),
  source text not null default 'manual' check (source in ('manual', 'signup')),
  active boolean not null default true,
  last_run_at timestamptz,
  last_found integer not null default 0,
  total_found integer not null default 0,
  last_error text,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (platform, handle)
);
comment on table public.outreach_seeds is 'Creadores semilla de la captación: a partir de cada uno se exploran seguidos, menciones, vídeos relacionados y hashtags.';

drop trigger if exists outreach_seeds_updated_at on public.outreach_seeds;
create trigger outreach_seeds_updated_at before update on public.outreach_seeds for each row execute function public.set_updated_at();

alter table public.outreach_leads add column if not exists seed_id uuid references public.outreach_seeds (id) on delete set null;
alter table public.outreach_leads add column if not exists source text not null default 'search' check (source in ('search', 'following', 'related', 'mention', 'manual'));
create index if not exists outreach_leads_seed_idx on public.outreach_leads (seed_id);
alter table public.outreach_searches add column if not exists seed_id uuid references public.outreach_seeds (id) on delete set null;

alter table public.outreach_seeds enable row level security;
revoke all on public.outreach_seeds from anon, authenticated;
grant select, insert, update, delete on public.outreach_seeds to authenticated;
grant all on public.outreach_seeds to service_role;
drop policy if exists outreach_seeds_admin on public.outreach_seeds;
create policy outreach_seeds_admin on public.outreach_seeds for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
