-- Panel de administración «Plataforma» (auditoría 2026-11).
-- Precio sugerido manual y versión de parámetros (#166, #179), registro de correos (#172), respuestas a mensajes de
-- contacto (#177), permisos por admin y doble aprobación de pagos (#264), índices del historial (#180) y lecturas
-- agregadas para la bandeja y las listas, sin descargar tablas enteras para contar (#181, #184, #189, #263).
-- Idempotente: se puede volver a ejecutar.

-- ---------- Precio sugerido (#166, #179) ----------
-- suggested_price_cents sigue siendo el sugerido efectivo (lo que ven creador y artistas):
--   suggested_override_cents  → valor fijado a mano por el admin (null = se usa el calculado);
--   suggested_computed_cents  → lo que da la fórmula con los parámetros vigentes;
--   suggested_pricing_at      → updated_at de config.pricing con el que se calculó (versión de los parámetros).
alter table public.creators add column if not exists suggested_override_cents integer;
alter table public.creators add column if not exists suggested_computed_cents integer;
alter table public.creators add column if not exists suggested_pricing_at timestamptz;
do $$ begin
  alter table public.creators add constraint creators_suggested_override_range check (suggested_override_cents is null or suggested_override_cents between 0 and 100000000);
exception when duplicate_object then null; end $$;
-- Sin privilegio de UPDATE para authenticated (los privilegios de columna de creators no lo incluyen): solo el servidor.
-- Hasta ahora no se distinguía: lo guardado pasa a ser el calculado (la versión de los parámetros queda sin fecha).
update public.creators set suggested_computed_cents = suggested_price_cents where suggested_computed_cents is null and suggested_price_cents is not null;

-- ---------- Registro de correos (#172) ----------
create table if not exists public.email_log (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  last_attempt_at timestamptz not null default now(),
  to_emails text[] not null,
  subject text not null,
  template text,
  status text not null check (status in ('sent', 'failed', 'skipped')),
  error text,
  attempts integer not null default 1 check (attempts >= 1),
  provider_id text,
  context jsonb,
  -- Copia del correo para poder reintentarlo desde la bandeja (solo los que fallan).
  payload jsonb
);
create index if not exists email_log_created_idx on public.email_log (created_at desc);
create index if not exists email_log_failed_idx on public.email_log (created_at desc) where status = 'failed';
alter table public.email_log enable row level security;
revoke all on table public.email_log from anon, authenticated;
grant all on table public.email_log to service_role;

-- ---------- Mensajes de contacto: quién los gestiona y respuestas (#177) ----------
alter table public.contact_messages add column if not exists handled_by uuid references public.profiles (id) on delete set null;
alter table public.contact_messages add column if not exists handled_at timestamptz;
create index if not exists contact_messages_pending_idx on public.contact_messages (created_at desc) where not handled;

create table if not exists public.contact_replies (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.contact_messages (id) on delete cascade,
  author_id uuid references public.profiles (id) on delete set null,
  body text not null check (char_length(body) between 1 and 5000),
  email_status text not null default 'sent' check (email_status in ('sent', 'failed', 'skipped')),
  email_error text,
  created_at timestamptz not null default now()
);
create index if not exists contact_replies_message_idx on public.contact_replies (message_id, created_at);
alter table public.contact_replies enable row level security;
revoke all on table public.contact_replies from anon, authenticated;
grant all on table public.contact_replies to service_role;

-- ---------- Permisos por admin y doble aprobación (#264) ----------
-- null = todos los permisos (los admins que ya existen siguen pudiendo todo). Lista vacía = solo lectura.
alter table public.profiles add column if not exists admin_permissions text[];
-- Sin privilegio de UPDATE para authenticated (privilegios por columna de profiles): solo el servidor.

create table if not exists public.money_approvals (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('payout_paid', 'earning', 'org_transaction')),
  payload jsonb not null,
  amount_cents bigint not null check (amount_cents >= 0),
  summary text not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'failed')),
  requested_by uuid not null references public.profiles (id),
  decided_by uuid references public.profiles (id),
  decided_at timestamptz,
  decision_note text,
  result jsonb,
  created_at timestamptz not null default now(),
  -- La segunda persona tiene que ser otra.
  constraint money_approvals_four_eyes check (decided_by is null or decided_by <> requested_by)
);
create index if not exists money_approvals_pending_idx on public.money_approvals (created_at) where status = 'pending';
alter table public.money_approvals enable row level security;
revoke all on table public.money_approvals from anon, authenticated;
grant all on table public.money_approvals to service_role;

-- ---------- Historial por objeto (#180) ----------
create index if not exists activity_log_object_idx on public.activity_log (object_type, object_id, created_at desc);
create index if not exists activity_log_action_idx on public.activity_log (action, created_at desc);

-- ---------- Lecturas agregadas del admin (#181, #189, #263) ----------
-- Todas solo para la service role (el servidor ya ha comprobado que quien llama es admin).

-- Contadores de la bandeja y del menú: una sola consulta, los mismos números en los dos sitios.
create or replace function public.admin_counts()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'pending_creators', (select count(*) from public.creators where review_status = 'pending'),
    'messages', (select count(*) from public.contact_messages where not handled),
    'payouts_open', (select count(*) from public.payouts where status in ('requested', 'invoice_received')),
    'payouts_stuck', (select count(*) from public.payouts where status = 'invoice_received' and updated_at < now() - interval '7 days'),
    'stats_pending', (select count(*) from public.stats_uploads where status = 'pending'),
    'applications', (select count(*) from public.campaign_applications where status = 'requested'),
    'links', (select count(*) from public.creator_accounts where link_status = 'pending' and link_code is not null),
    'videos_submitted', (select count(*) from public.campaign_videos where status = 'submitted'),
    'overdue', (select count(*) from public.campaign_applications a
                 where a.status = 'accepted' and a.deadline_at < now()
                   and not exists (select 1 from public.campaign_videos v where v.application_id = a.id)),
    'campaigns_pending', (select count(*) from public.campaigns where status = 'pending_approval'),
    'invoices_overdue', (select count(*) from public.org_invoices where status = 'pending' and issued_at < (now() - interval '30 days')::date),
    'emails_failed', (select count(*) from public.email_log where status = 'failed' and created_at > now() - interval '7 days'),
    'approvals', (select count(*) from public.money_approvals where status = 'pending')
  );
$$;

-- Creadores aceptados que no han entregado el primer vídeo a tiempo.
create or replace function public.admin_overdue_applications(p_limit integer default 20)
returns table (id uuid, campaign_id uuid, creator_id uuid, deadline_at timestamptz)
language sql stable security definer set search_path = public as $$
  select a.id, a.campaign_id, a.creator_id, a.deadline_at
  from public.campaign_applications a
  where a.status = 'accepted' and a.deadline_at < now()
    and not exists (select 1 from public.campaign_videos v where v.application_id = a.id)
  order by a.deadline_at
  limit greatest(1, least(coalesce(p_limit, 20), 200));
$$;

-- Búsqueda de creadores por nombre, email, usuario de redes o país, con estado y paginación (#184, #188).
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
    where (p_status is null or p_status = 'all' or c.review_status::text = p_status)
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

-- Equipo, campañas y saldo de varias organizaciones (para la lista, sin descargar todos los miembros) (#189).
create or replace function public.admin_org_stats(p_ids uuid[])
returns table (org_id uuid, members integer, campaigns integer, active_campaigns integer, balance_cents bigint)
language sql stable security definer set search_path = public as $$
  select o.id,
         (select count(*)::int from public.organization_members m where m.org_id = o.id and m.status <> 'removed'),
         (select count(*)::int from public.campaigns c where c.org_id = o.id),
         (select count(*)::int from public.campaigns c where c.org_id = o.id and c.status = 'active'),
         coalesce((select sum(t.amount_cents) from public.org_transactions t where t.org_id = o.id), 0)::bigint
  from public.organizations o
  where o.id = any (p_ids);
$$;

-- Propuestas y vídeos de varias campañas (#189).
create or replace function public.admin_campaign_stats(p_ids uuid[])
returns table (campaign_id uuid, applications integer, accepted integer, requested integer, videos_submitted integer)
language sql stable security definer set search_path = public as $$
  select c.id,
         (select count(*)::int from public.campaign_applications a where a.campaign_id = c.id),
         (select count(*)::int from public.campaign_applications a where a.campaign_id = c.id and a.status = 'accepted'),
         (select count(*)::int from public.campaign_applications a where a.campaign_id = c.id and a.status = 'requested'),
         (select count(*)::int from public.campaign_videos v where v.campaign_id = c.id and v.status = 'submitted')
  from public.campaigns c
  where c.id = any (p_ids);
$$;

revoke all on function public.admin_counts() from public, anon, authenticated;
revoke all on function public.admin_overdue_applications(integer) from public, anon, authenticated;
revoke all on function public.admin_creator_search(text, text, integer, integer) from public, anon, authenticated;
revoke all on function public.admin_org_stats(uuid[]) from public, anon, authenticated;
revoke all on function public.admin_campaign_stats(uuid[]) from public, anon, authenticated;
grant execute on function public.admin_counts(), public.admin_overdue_applications(integer), public.admin_creator_search(text, text, integer, integer),
  public.admin_org_stats(uuid[]), public.admin_campaign_stats(uuid[]) to service_role;
