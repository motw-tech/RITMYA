-- Captación de creadores (10/11/2026): Admin → Creadores → Captación. Un agente busca creadores en TikTok (Apify)
-- por hashtags y búsquedas, guarda los que publican un email de contacto en su bio y les escribe (primer correo y un
-- recordatorio) con límite diario, enlace de baja y lista de exclusión. Se ejecuta a diario (/api/cron/captacion).

create table if not exists public.outreach_searches (
  id uuid primary key default gen_random_uuid(),
  kind text not null default 'hashtag' check (kind in ('hashtag', 'keyword')),
  query text not null check (length(trim(query)) between 1 and 120),
  active boolean not null default true,
  -- Cuántos vídeos pide a Apify en cada pasada (cada vídeo trae a su autor).
  results_per_run integer not null default 100 check (results_per_run between 10 and 500),
  last_run_at timestamptz,
  last_found integer not null default 0,
  total_found integer not null default 0,
  last_error text,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.outreach_searches is 'Búsquedas de creadores (hashtag o texto) que el agente de captación lanza cada día en TikTok.';

create table if not exists public.outreach_leads (
  id uuid primary key default gen_random_uuid(),
  platform text not null default 'tiktok' check (platform in ('tiktok', 'instagram')),
  handle text not null check (length(handle) between 1 and 80),
  display_name text check (display_name is null or length(display_name) <= 160),
  email text check (email is null or (length(email) <= 254 and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$')),
  bio text check (bio is null or length(bio) <= 2000),
  followers integer check (followers is null or followers >= 0),
  -- Media de views de los vídeos vistos en la búsqueda (no es la mediana de la cuenta: solo orienta).
  avg_views integer check (avg_views is null or avg_views >= 0),
  posts_seen integer not null default 0,
  region text check (region is null or length(region) <= 8),
  avatar_url text check (avatar_url is null or length(avatar_url) <= 1000),
  search_id uuid references public.outreach_searches (id) on delete set null,
  status text not null default 'new' check (status in ('new', 'no_email', 'sent', 'followed_up', 'replied', 'signed_up', 'unsubscribed', 'bounced', 'excluded')),
  -- Enlace de baja: /api/captacion/baja?t=<token>.
  token text not null unique default encode(extensions.gen_random_bytes(18), 'hex') check (token ~ '^[0-9a-f]{32,64}$'),
  attempts integer not null default 0,
  last_error text,
  sent_at timestamptz,
  follow_up_at timestamptz,
  follow_up_sent_at timestamptz,
  signed_up_at timestamptz,
  signed_up_user_id uuid references auth.users (id) on delete set null,
  note text check (note is null or length(note) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (platform, handle)
);
comment on table public.outreach_leads is 'Creadores encontrados por el agente de captación y el estado de su contacto por email.';
create index if not exists outreach_leads_status_idx on public.outreach_leads (status, followers desc);
create index if not exists outreach_leads_email_idx on public.outreach_leads (lower(email));
create index if not exists outreach_leads_follow_up_idx on public.outreach_leads (follow_up_at) where status = 'sent';

create table if not exists public.outreach_messages (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references public.outreach_leads (id) on delete cascade,
  step smallint not null check (step in (1, 2)),
  subject text not null,
  body_text text not null,
  ok boolean not null default false,
  error text,
  created_at timestamptz not null default now()
);
comment on table public.outreach_messages is 'Correos de captación enviados (1 = primer correo, 2 = recordatorio).';
create index if not exists outreach_messages_created_idx on public.outreach_messages (created_at desc);
create index if not exists outreach_messages_lead_idx on public.outreach_messages (lead_id);

create table if not exists public.outreach_suppressions (
  email text primary key check (email = lower(email) and length(email) <= 254),
  reason text not null default 'unsubscribed' check (reason in ('unsubscribed', 'bounced', 'manual')),
  created_at timestamptz not null default now()
);
comment on table public.outreach_suppressions is 'Emails a los que no se vuelve a escribir (baja, rebote o exclusión manual).';

drop trigger if exists outreach_searches_updated_at on public.outreach_searches;
create trigger outreach_searches_updated_at before update on public.outreach_searches for each row execute function public.set_updated_at();
drop trigger if exists outreach_leads_updated_at on public.outreach_leads;
create trigger outreach_leads_updated_at before update on public.outreach_leads for each row execute function public.set_updated_at();

-- Solo admins; el cron y la baja pública usan la clave de servicio.
alter table public.outreach_searches enable row level security;
alter table public.outreach_leads enable row level security;
alter table public.outreach_messages enable row level security;
alter table public.outreach_suppressions enable row level security;
revoke all on public.outreach_searches, public.outreach_leads, public.outreach_messages, public.outreach_suppressions from anon, authenticated;
grant select, insert, update, delete on public.outreach_searches, public.outreach_leads, public.outreach_messages, public.outreach_suppressions to authenticated;
grant all on public.outreach_searches, public.outreach_leads, public.outreach_messages, public.outreach_suppressions to service_role;
drop policy if exists outreach_searches_admin on public.outreach_searches;
create policy outreach_searches_admin on public.outreach_searches for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
drop policy if exists outreach_leads_admin on public.outreach_leads;
create policy outreach_leads_admin on public.outreach_leads for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
drop policy if exists outreach_messages_admin on public.outreach_messages;
create policy outreach_messages_admin on public.outreach_messages for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
drop policy if exists outreach_suppressions_admin on public.outreach_suppressions;
create policy outreach_suppressions_admin on public.outreach_suppressions for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));

-- Marca como registrados los contactos cuyo email ya tiene cuenta (lee auth.users: solo la clave de servicio).
create or replace function public.outreach_mark_signups()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  n integer;
begin
  with hits as (
    select l.id, u.id as user_id
    from public.outreach_leads l
    join auth.users u on lower(u.email) = lower(l.email)
    where l.email is not null and l.status in ('new', 'sent', 'followed_up', 'replied')
  )
  update public.outreach_leads l
    set status = 'signed_up', signed_up_at = now(), signed_up_user_id = h.user_id
    from hits h where h.id = l.id;
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke all on function public.outreach_mark_signups() from public, anon, authenticated;
grant execute on function public.outreach_mark_signups() to service_role;
