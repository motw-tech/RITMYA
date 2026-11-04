-- =====================================================================
-- Funcionalidades nuevas · Borrador → aprobación → publicación → verificación (#291), views de cada vídeo
-- (#146, #117), bonus por rendimiento (#289, #34, #178) y registro de tareas programadas (#222).
--
--  · El creador sube el BORRADOR (archivo); la organización lo aprueba antes de publicarse. Después el creador
--    publica en su red y pega el enlace; se verifica (Apify o revisión manual) y se sigue a 7 y 30 días.
--  · Momento del abono (pendiente de #288): config campaigns.pay_on = 'approval' (por defecto, como hasta ahora:
--    se paga al aprobar el borrador) o 'publication' (se paga al verificar la publicación).
--  · Bonus: objetivo por creador fijado al aceptar (bonus_multiplier × su mediana) e importe = bonus_pct_of_price %
--    del precio. Se financia con la bolsa de la campaña: al aprobar cada vídeo se reserva su bonus posible (con un
--    tope de bonus_pool_pct % de la bolsa); el día bonus_day (30) se paga si el vídeo sigue publicado y llegó al
--    objetivo (movimiento 'bonus' pendiente → disponible, con su cargo a la organización en la misma transacción).
-- Idempotente (if not exists / create or replace).
-- =====================================================================

-- ---------- Configuración ----------
insert into public.config (key, value, description)
values ('campaigns', '{"pay_on": "approval", "publish_days": 3, "publish_grace_hours": 24, "bonus_day": 30, "auto_verify": true}',
        'Flujo de vídeos: momento del abono, plazo para publicar tras la aprobación y día del bonus')
on conflict (key) do update set value = excluded.value || public.config.value;

create or replace function public.campaign_setting(p_key text, p_default text)
returns text language sql stable security definer set search_path = public as $$
  select coalesce((select value ->> p_key from public.config where key = 'campaigns'), p_default);
$$;

-- 'approval' (por defecto) o 'publication'. Cualquier otro valor se trata como 'approval'.
create or replace function public.video_pay_on()
returns text language sql stable security definer set search_path = public as $$
  select case when public.campaign_setting('pay_on', 'approval') = 'publication' then 'publication' else 'approval' end;
$$;

-- Red de un enlace publicado (para vídeos antiguos que se subieron con enlace).
create or replace function public.url_platform(p_url text)
returns public.platform language sql immutable as $$
  select case
    when p_url ~* '^https?://([a-z0-9-]+\.)*tiktok\.com/' then 'tiktok'
    when p_url ~* '^https?://([a-z0-9-]+\.)*instagram\.com/' then 'instagram'
    when p_url ~* '^https?://([a-z0-9-]+\.)*(youtube\.com|youtu\.be)/' then 'youtube'
  end::public.platform;
$$;

-- ---------- Columnas nuevas ----------
-- Campañas: hashtags obligatorios en la publicación (sin #).
alter table public.campaigns add column if not exists hashtags text[] not null default '{}';
comment on column public.campaigns.hashtags is 'Hashtags que debe llevar la publicación (sin #). Se comprueban al verificar el enlace.';

-- Propuestas: objetivo y bonus fijados al aceptar.
alter table public.campaign_applications add column if not exists bonus_median_views bigint;
alter table public.campaign_applications add column if not exists bonus_multiplier numeric(6,2);
alter table public.campaign_applications add column if not exists bonus_pct numeric(6,2);
alter table public.campaign_applications add column if not exists bonus_target_views bigint;
alter table public.campaign_applications add column if not exists bonus_cents integer;
comment on column public.campaign_applications.bonus_target_views is 'Views que tiene que alcanzar cada vídeo a los 30 días para cobrar el bonus (multiplicador × mediana al aceptar).';

-- Vídeos: publicación, verificación, métricas y bonus.
alter table public.campaign_videos add column if not exists publication_status text;
alter table public.campaign_videos add column if not exists publish_deadline_at timestamptz;
alter table public.campaign_videos add column if not exists published_url text;
alter table public.campaign_videos add column if not exists platform public.platform;
alter table public.campaign_videos add column if not exists external_id text;
alter table public.campaign_videos add column if not exists publication_submitted_at timestamptz;
alter table public.campaign_videos add column if not exists published_at timestamptz;
alter table public.campaign_videos add column if not exists verified_at timestamptz;
alter table public.campaign_videos add column if not exists verified_by uuid;
alter table public.campaign_videos add column if not exists verification jsonb;
alter table public.campaign_videos add column if not exists verification_note text;
alter table public.campaign_videos add column if not exists removed_at timestamptz;
alter table public.campaign_videos add column if not exists likes bigint;
alter table public.campaign_videos add column if not exists comments bigint;
alter table public.campaign_videos add column if not exists shares bigint;
alter table public.campaign_videos add column if not exists views_measured_at timestamptz;
alter table public.campaign_videos add column if not exists views_7d bigint;
alter table public.campaign_videos add column if not exists views_30d bigint;
alter table public.campaign_videos add column if not exists missing_checks integer not null default 0;
alter table public.campaign_videos add column if not exists bonus_target_views bigint;
alter table public.campaign_videos add column if not exists bonus_cents integer;
alter table public.campaign_videos add column if not exists bonus_reserved_cents integer;
alter table public.campaign_videos add column if not exists bonus_status text;
alter table public.campaign_videos add column if not exists bonus_earning_id uuid;
alter table public.campaign_videos add column if not exists bonus_evaluated_at timestamptz;
alter table public.campaign_videos add column if not exists bonus_note text;
comment on column public.campaign_videos.publication_status is 'Tras aprobar el borrador: pending (falta el enlace) → submitted (enlace pegado) → verified | failed (no cumple: el creador pega otro) ; removed = retirado de la red.';
comment on column public.campaign_videos.bonus_status is 'reserved (reservado en la bolsa) → pending (objetivo alcanzado, a la espera del día 30) → granted | missed | void.';

alter table public.campaign_videos drop constraint if exists campaign_videos_publication_status_check;
alter table public.campaign_videos add constraint campaign_videos_publication_status_check
  check (publication_status is null or publication_status in ('pending', 'submitted', 'verified', 'failed', 'removed'));
alter table public.campaign_videos drop constraint if exists campaign_videos_bonus_status_check;
alter table public.campaign_videos add constraint campaign_videos_bonus_status_check
  check (bonus_status is null or bonus_status in ('reserved', 'pending', 'granted', 'missed', 'void'));
alter table public.campaign_videos drop constraint if exists campaign_videos_verified_by_fkey;
alter table public.campaign_videos add constraint campaign_videos_verified_by_fkey foreign key (verified_by) references public.profiles (id) on delete set null;
alter table public.campaign_videos drop constraint if exists campaign_videos_bonus_earning_id_fkey;
alter table public.campaign_videos add constraint campaign_videos_bonus_earning_id_fkey foreign key (bonus_earning_id) references public.earnings (id) on delete restrict;

-- Con pay_on = 'publication' un vídeo aprobado (borrador) puede no estar pagado todavía: se paga al verificar.
-- Lo que no puede existir es un vídeo verificado o anulado sin su pago.
alter table public.campaign_videos drop constraint if exists videos_values;
alter table public.campaign_videos add constraint videos_values check (
  coalesce(price_cents, 1) > 0 and coalesce(views, 0) >= 0
  and (status <> 'cancelled' or (price_cents is not null and earning_id is not null))
  and (status <> 'approved' or price_cents is not null)
  and (status <> 'approved' or earning_id is not null or coalesce(publication_status, 'pending') <> 'verified')
  and coalesce(bonus_reserved_cents, 0) >= 0 and coalesce(bonus_cents, 1) > 0) not valid;
do $$ begin
  alter table public.campaign_videos validate constraint videos_values;
exception when others then raise warning 'videos_values: %', sqlerrm;
end $$;

create index if not exists campaign_videos_publication_idx on public.campaign_videos (publication_status) where status = 'approved';
create index if not exists campaign_videos_bonus_idx on public.campaign_videos (bonus_status) where bonus_status in ('reserved', 'pending');
create index if not exists campaign_videos_bonus_earning_idx on public.campaign_videos (bonus_earning_id);
create index if not exists campaign_videos_verified_by_idx on public.campaign_videos (verified_by);
create unique index if not exists campaign_videos_published_url_uq on public.campaign_videos (published_url)
  where published_url is not null and publication_status in ('submitted', 'verified');
-- Un solo bonus automático por vídeo.
create unique index if not exists earnings_one_bonus_per_video on public.earnings (video_id) where kind = 'bonus' and status <> 'cancelled' and video_id is not null;

-- Vídeos ya aprobados antes de este cambio: los que tienen enlace se dan por publicados (los aprobó la
-- organización viéndolos en la red); los que solo tienen archivo quedan pendientes de publicar.
update public.campaign_videos
   set publication_status = 'verified', published_url = video_url, platform = public.url_platform(video_url),
       published_at = coalesce(decided_at, created_at), verified_at = coalesce(decided_at, created_at),
       verification = '{"legacy": true}'
 where status = 'approved' and publication_status is null and video_url is not null and earning_id is not null
   and not exists (select 1 from public.campaign_videos x where x.published_url = campaign_videos.video_url and x.id <> campaign_videos.id);
update public.campaign_videos set publication_status = 'pending', publish_deadline_at = now() + interval '7 days'
 where status = 'approved' and publication_status is null;

-- ---------- Histórico de métricas por vídeo ----------
create table if not exists public.video_metrics (
  id uuid primary key default gen_random_uuid(),
  video_id uuid not null references public.campaign_videos (id) on delete cascade,
  measured_at timestamptz not null default now(),
  found boolean not null default true,
  views bigint,
  likes bigint,
  comments bigint,
  shares bigint,
  source text not null default 'apify' check (source in ('apify', 'manual')),
  created_by uuid references public.profiles (id) on delete set null,
  raw jsonb
);
create index if not exists video_metrics_video_idx on public.video_metrics (video_id, measured_at desc);
create index if not exists video_metrics_created_by_idx on public.video_metrics (created_by);
alter table public.video_metrics enable row level security;
grant select on public.video_metrics to authenticated;
drop policy if exists "video metrics: read" on public.video_metrics;
-- Quien ve el vídeo (RLS de campaign_videos) ve sus métricas.
create policy "video metrics: read" on public.video_metrics for select to authenticated
  using (exists (select 1 from public.campaign_videos v where v.id = video_id));

-- ---------- Tareas programadas: registro, avisos enviados y foto del ranking ----------
create table if not exists public.cron_runs (
  id uuid primary key default gen_random_uuid(),
  job text not null,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  ok boolean,
  summary jsonb,
  error text
);
create index if not exists cron_runs_job_idx on public.cron_runs (job, started_at desc);
alter table public.cron_runs enable row level security;

create table if not exists public.scheduled_notices (
  key text primary key,
  sent_at timestamptz not null default now(),
  details jsonb
);
alter table public.scheduled_notices enable row level security;

create table if not exists public.ranking_snapshots (
  quarter text primary key,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  rows jsonb not null,
  created_at timestamptz not null default now()
);
alter table public.ranking_snapshots enable row level security;

-- ---------- Bonus: objetivo al aceptar ----------
-- Mediana de referencia: la de la cuenta vinculada de la red de la propuesta (si la hay) o de TikTok; nunca
-- cifras de redes fuera de alcance. Primero cuentas vinculadas y verificadas.
create or replace function public.creator_reference_median(p_creator uuid, p_platform public.platform default null)
returns bigint language sql stable security definer set search_path = public as $$
  select median_views_30d::bigint from public.creator_accounts
  where creator_id = p_creator and coalesce(median_views_30d, 0) > 0 and platform in ('tiktok', 'instagram', 'youtube')
  order by (link_status = 'linked') desc, (platform = coalesce(p_platform, 'tiktok')) desc, (platform = 'tiktok') desc, verified desc, measured_at desc nulls last
  limit 1;
$$;

-- Al pasar a "accepted" (o cambiar el precio acordado) se fija el objetivo y el bonus con los parámetros del momento.
create or replace function public.set_application_bonus_target()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_median bigint; v_mult numeric; v_pct numeric; v_platform public.platform;
begin
  if new.status <> 'accepted' or new.agreed_cents is null then return new; end if;
  if tg_op = 'UPDATE' and old.status = 'accepted' and old.agreed_cents is not distinct from new.agreed_cents then return new; end if;
  v_mult := public.commission_pct('bonus_multiplier', 2);
  v_pct := public.commission_pct('bonus_pct_of_price', 30);
  -- Red de la propuesta, si la tabla tiene esa columna (la añade la migración del panel del creador).
  v_platform := nullif(to_jsonb(new) ->> 'platform', '')::public.platform;
  v_median := public.creator_reference_median(new.creator_id, v_platform);
  new.bonus_median_views := v_median;
  new.bonus_multiplier := v_mult;
  new.bonus_pct := v_pct;
  if v_median is null or v_mult <= 0 or v_pct <= 0 then
    new.bonus_target_views := null;
    new.bonus_cents := null;
  else
    new.bonus_target_views := ceil(v_median * v_mult)::bigint;
    new.bonus_cents := nullif(round(new.agreed_cents * v_pct / 100.0)::int, 0);
  end if;
  return new;
end $$;
drop trigger if exists campaign_applications_bonus_target on public.campaign_applications;
create trigger campaign_applications_bonus_target before insert or update of status, agreed_cents on public.campaign_applications
  for each row execute function public.set_application_bonus_target();

-- Propuestas ya aceptadas: objetivo para sus próximos vídeos (los ya aprobados no generan bonus retroactivo).
update public.campaign_applications a
   set bonus_median_views = m.median, bonus_multiplier = public.commission_pct('bonus_multiplier', 2), bonus_pct = public.commission_pct('bonus_pct_of_price', 30),
       bonus_target_views = case when m.median is not null and public.commission_pct('bonus_multiplier', 2) > 0 and public.commission_pct('bonus_pct_of_price', 30) > 0
                                 then ceil(m.median * public.commission_pct('bonus_multiplier', 2))::bigint end,
       bonus_cents = case when m.median is not null and public.commission_pct('bonus_multiplier', 2) > 0 and public.commission_pct('bonus_pct_of_price', 30) > 0
                          then nullif(round(a.agreed_cents * public.commission_pct('bonus_pct_of_price', 30) / 100.0)::int, 0) end
  from (select x.id, public.creator_reference_median(x.creator_id, nullif(to_jsonb(x) ->> 'platform', '')::public.platform) as median
          from public.campaign_applications x where x.status = 'accepted') m
 where a.id = m.id and a.status = 'accepted' and a.agreed_cents is not null and a.bonus_multiplier is null;

-- ---------- Bolsa: lo comprometido además de lo gastado ----------
-- Reservas de bonus + vídeos aprobados aún sin pagar (pay_on = 'publication'), sin contar p_except.
create or replace function public.campaign_committed(p_campaign uuid, p_except uuid default null)
returns bigint language sql stable security definer set search_path = public as $$
  select (coalesce(sum(case when bonus_status = 'reserved' then coalesce(bonus_reserved_cents, 0) else 0 end), 0)
        + coalesce(sum(case when earning_id is null then coalesce(price_cents, 0) else 0 end), 0))::bigint
  from public.campaign_videos
  where campaign_id = p_campaign and status = 'approved' and id is distinct from p_except;
$$;

-- Bonus ya cargados en la campaña (en neto: con las anulaciones restadas).
create or replace function public.campaign_bonus_charged(p_campaign uuid)
returns bigint language sql stable security definer set search_path = public as $$
  select coalesce(sum(t.budget_used_cents), 0)::bigint
  from public.org_transactions t join public.earnings e on e.id = t.earning_id
  where t.campaign_id = p_campaign and e.kind = 'bonus';
$$;

create or replace function public.campaign_budget(p_campaign uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare c public.campaigns; v_spent bigint; v_pending bigint; v_pending_n int; v_unpaid bigint; v_unpaid_n int; v_reserved bigint;
begin
  select * into c from public.campaigns where id = p_campaign;
  if not found then raise exception 'Campaña no encontrada.' using hint = 'not_found'; end if;
  if not (public.is_service() or public.is_admin() or public.is_org_member(c.org_id)) then
    raise exception 'Sin permiso.' using errcode = '42501';
  end if;
  v_spent := public.campaign_spent(p_campaign);
  select coalesce(sum(a.agreed_cents), 0), count(*) into v_pending, v_pending_n
  from public.campaign_videos v join public.campaign_applications a on a.id = v.application_id
  where v.campaign_id = p_campaign and v.status = 'submitted' and a.status = 'accepted';
  select coalesce(sum(price_cents) filter (where earning_id is null), 0), count(*) filter (where earning_id is null),
         coalesce(sum(bonus_reserved_cents) filter (where bonus_status = 'reserved'), 0)
    into v_unpaid, v_unpaid_n, v_reserved
  from public.campaign_videos where campaign_id = p_campaign and status = 'approved';
  return jsonb_build_object(
    'budget_cents', c.budget_cents,
    'spent_cents', v_spent,
    'pending_cents', v_pending,
    'pending_videos', v_pending_n,
    'unpaid_cents', v_unpaid,
    'unpaid_videos', v_unpaid_n,
    'bonus_reserved_cents', v_reserved,
    'bonus_charged_cents', public.campaign_bonus_charged(p_campaign),
    'bonus_pool_cents', case when c.budget_cents is null then null else floor(c.budget_cents * public.commission_pct('bonus_pool_pct', 20) / 100.0)::bigint end,
    'free_cents', case when c.budget_cents is null then null else c.budget_cents - v_spent - v_pending - v_unpaid - v_reserved end,
    'charges_cents', (select coalesce(-sum(amount_cents), 0) from public.org_transactions where campaign_id = p_campaign and kind = 'charge')
  );
end $$;

-- ---------- Vídeos ----------
-- Subida del BORRADOR: siempre archivo (el enlace se pega después de la aprobación, con submit_publication).
-- Se exige con un trigger para no depender de la firma de submit_video (la cambian otras migraciones).
create or replace function public.campaign_videos_require_draft()
returns trigger language plpgsql set search_path = public as $$
begin
  if coalesce(trim(new.file_path), '') = '' then
    raise exception 'Sube el archivo del vídeo sin publicar: primero se aprueba el borrador y después lo publicas y pegas el enlace.' using hint = 'no_file';
  end if;
  -- Un borrador no está publicado: el enlace llega después, con submit_publication.
  new.video_url := null;
  return new;
end $$;
drop trigger if exists campaign_videos_require_draft on public.campaign_videos;
create trigger campaign_videos_require_draft before insert on public.campaign_videos
  for each row execute function public.campaign_videos_require_draft();

-- Pago de un vídeo aprobado: movimiento del creador + cargo a la organización + referido. El llamador ya tiene
-- bloqueadas organización → campaña → vídeo (approve_video o verify_publication).
create or replace function public.pay_video(p_video uuid, p_actor uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v public.campaign_videos; c public.campaigns; o public.organizations; v_balance bigint; v_name text; v_earning uuid; v_ref jsonb;
begin
  select * into v from public.campaign_videos where id = p_video;
  if v.earning_id is not null then raise exception 'Este vídeo ya está pagado.' using hint = 'already_paid'; end if;
  if v.price_cents is null or v.price_cents <= 0 then raise exception 'El vídeo no tiene precio acordado.' using hint = 'no_agreement'; end if;
  select * into c from public.campaigns where id = v.campaign_id;
  select * into o from public.organizations where id = c.org_id;
  select coalesce(sum(amount_cents), 0) into v_balance from public.org_transactions where org_id = o.id;
  if v_balance + o.credit_limit_cents - v.price_cents < 0 then
    raise exception 'No hay saldo suficiente: quedan % y este vídeo cuesta %. Añade saldo o habla con Viralizamos.',
      public.fmt_eur(v_balance), public.fmt_eur(v.price_cents) using hint = 'insufficient_balance';
  end if;
  select display_name into v_name from public.creators where user_id = v.creator_id;
  insert into public.earnings (creator_id, kind, campaign_name, campaign_id, sound, description, amount_cents, status, available_at, video_id, created_by)
  values (v.creator_id, 'video', c.name, c.id,
          case when c.song_title is not null then trim(coalesce(c.artist_name, '') || ' – ' || c.song_title) end,
          'Vídeo aprobado · ' || public.fmt_eur(v.price_cents), v.price_cents, 'available', now(), v.id, p_actor)
  returning id into v_earning;
  insert into public.org_transactions (org_id, kind, amount_cents, reason, campaign_id, video_id, earning_id, budget_used_cents, created_by)
  values (o.id, 'charge', -v.price_cents, 'Vídeo aprobado de ' || coalesce(v_name, 'creador'), c.id, v.id, v_earning, v.price_cents, p_actor);
  update public.campaign_videos set earning_id = v_earning where id = v.id;
  v_ref := public.create_referral_commission(v_earning, p_actor);
  return jsonb_build_object('earning_id', v_earning, 'price_cents', v.price_cents, 'referral', v_ref, 'org_id', o.id);
end $$;

-- Aprobar el BORRADOR (#291). Con pay_on = 'approval' (por defecto) paga en la misma transacción, igual que antes;
-- con 'publication' deja el pago para la verificación del enlace. Reserva en la bolsa el bonus posible (#289).
-- Incluye los cambios de la 20261104160000 (panel del artista): en pausa no se aprueba y devuelve la bolsa tras el cargo.
create or replace function public.approve_video(p_video uuid, p_actor uuid, p_by text, p_comment text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v public.campaign_videos;
  c public.campaigns;
  a public.campaign_applications;
  o public.organizations;
  v_price int;
  v_spent bigint;
  v_committed bigint;
  v_balance bigint;
  v_approved int;
  v_pay_on text;
  v_pay jsonb;
  v_reserve int := 0;
  v_bonus_status text;
  v_bonus_note text;
  v_cap bigint;
  v_bonus_used bigint;
  v_deadline timestamptz;
begin
  if p_by not in ('org', 'admin') then raise exception 'Actor no válido.'; end if;
  select * into v from public.campaign_videos where id = p_video;
  if not found then raise exception 'Vídeo no encontrado.' using hint = 'not_found'; end if;
  -- Orden de bloqueo: organización → campaña → vídeo (igual que las demás funciones de dinero de la organización).
  select * into o from public.organizations where id = (select org_id from public.campaigns where id = v.campaign_id) for update;
  select * into c from public.campaigns where id = v.campaign_id for update;
  select * into v from public.campaign_videos where id = p_video for update;
  if v.status = 'approved' then raise exception 'Este vídeo ya está aprobado y pagado.' using hint = 'already_approved'; end if;
  if v.status not in ('submitted', 'changes_requested') then raise exception 'Este vídeo ya no está pendiente de revisión.' using hint = 'not_reviewable'; end if;
  if c.status = 'paused' then raise exception 'La campaña está pausada: reanúdala para aprobar vídeos.' using hint = 'campaign_paused'; end if;
  if c.status not in ('approved', 'active', 'finished') then raise exception 'La campaña no está en marcha.' using hint = 'campaign_closed'; end if;

  select * into a from public.campaign_applications
    where id = v.application_id and campaign_id = v.campaign_id and creator_id = v.creator_id;
  if not found or a.status <> 'accepted' or a.agreed_cents is null then
    raise exception 'Este vídeo no corresponde a un creador aceptado en la campaña.' using hint = 'no_agreement';
  end if;
  v_price := a.agreed_cents;

  if c.max_videos_per_creator is not null then
    select count(*) into v_approved from public.campaign_videos where campaign_id = c.id and creator_id = v.creator_id and status = 'approved';
    if v_approved >= c.max_videos_per_creator then
      raise exception 'Este creador ya tiene % de % vídeos aprobados (el máximo de la campaña).', v_approved, c.max_videos_per_creator using hint = 'max_videos';
    end if;
  end if;

  v_spent := public.campaign_spent(c.id);
  v_committed := public.campaign_committed(c.id, v.id);
  if c.budget_cents is not null and v_spent + v_committed + v_price > c.budget_cents then
    if v_committed > 0 then
      raise exception 'No queda bolsa suficiente: quedan % libres (hay % reservados para bonus y vídeos por publicar) y este vídeo cuesta %. Amplía la bolsa desde la cabecera de la campaña o rechaza el vídeo.',
        public.fmt_eur(greatest(c.budget_cents - v_spent - v_committed, 0)), public.fmt_eur(v_committed), public.fmt_eur(v_price) using hint = 'budget_exceeded';
    end if;
    raise exception 'No queda bolsa suficiente: quedan % y este vídeo cuesta %. Amplía la bolsa desde la cabecera de la campaña o rechaza el vídeo.',
      public.fmt_eur(greatest(c.budget_cents - v_spent, 0)), public.fmt_eur(v_price) using hint = 'budget_exceeded';
  end if;

  select coalesce(sum(amount_cents), 0) into v_balance from public.org_transactions where org_id = o.id;
  if v_balance + o.credit_limit_cents - v_price < 0 then
    raise exception 'No hay saldo suficiente: quedan % y este vídeo cuesta %. Añade saldo o habla con Viralizamos.',
      public.fmt_eur(v_balance), public.fmt_eur(v_price) using hint = 'insufficient_balance';
  end if;

  -- Bonus posible: se reserva en la bolsa (tope: bonus_pool_pct % de la bolsa). Nunca bloquea la aprobación.
  if a.bonus_target_views is not null and coalesce(a.bonus_cents, 0) > 0 then
    if c.budget_cents is null then
      v_reserve := a.bonus_cents;
    else
      v_cap := floor(c.budget_cents * public.commission_pct('bonus_pool_pct', 20) / 100.0);
      v_bonus_used := public.campaign_bonus_charged(c.id)
        + (select coalesce(sum(bonus_reserved_cents), 0) from public.campaign_videos where campaign_id = c.id and status = 'approved' and bonus_status = 'reserved');
      v_reserve := greatest(0, least(a.bonus_cents::bigint, v_cap - v_bonus_used, c.budget_cents - v_spent - v_committed - v_price))::int;
    end if;
    v_bonus_status := case when v_reserve > 0 then 'reserved' else 'void' end;
    v_bonus_note := case when v_reserve = 0 then 'No quedaba bolsa para bonus en la campaña al aprobar el vídeo.'
                         when v_reserve < a.bonus_cents then 'Bonus limitado a lo que quedaba en la bolsa de bonus.' end;
  end if;

  v_deadline := now() + make_interval(days => greatest(1, coalesce(public.campaign_setting('publish_days', '3')::int, 3)));
  v_pay_on := public.video_pay_on();
  update public.campaign_videos
    set status = 'approved', org_comment = nullif(trim(p_comment), ''), decided_by = p_actor, decided_at = now(),
        price_cents = v_price, creator_pct = 0, platform_pct = 0,
        -- Vídeos subidos con enlace antes del flujo de borrador: el enlace pasa directamente a verificación.
        publication_status = case when v.video_url is not null then 'submitted' else 'pending' end,
        published_url = case when v.video_url is not null then v.video_url end,
        platform = case when v.video_url is not null then public.url_platform(v.video_url) end,
        publication_submitted_at = case when v.video_url is not null then now() end,
        publish_deadline_at = v_deadline,
        bonus_target_views = case when v_bonus_status is not null then a.bonus_target_views end,
        bonus_cents = case when v_bonus_status is not null then a.bonus_cents end,
        bonus_reserved_cents = case when v_bonus_status is not null then v_reserve end,
        bonus_status = v_bonus_status, bonus_note = v_bonus_note
    where id = v.id;
  if v_pay_on = 'approval' then
    v_pay := public.pay_video(v.id, p_actor);
  end if;
  perform public.log_activity(p_actor, 'video.approved_by_' || p_by, 'campaign', c.id::text,
                              jsonb_build_object('video', v.id, 'price', v_price, 'earning', v_pay -> 'earning_id', 'referral', v_pay -> 'referral',
                                                 'pay_on', v_pay_on, 'bonus_reserved', v_reserve));
  return jsonb_build_object('earning_id', v_pay -> 'earning_id', 'price_cents', v_price, 'creator_id', v.creator_id, 'campaign_id', c.id,
                            'org_id', o.id, 'referral', v_pay -> 'referral', 'paid', v_pay is not null, 'pay_on', v_pay_on,
                            'budget_cents', c.budget_cents, 'spent_before_cents', v_spent,
                            'spent_cents', v_spent + case when v_pay is not null then v_price else 0 end,
                            'balance_cents', v_balance - case when v_pay is not null then v_price else 0 end,
                            'publish_deadline_at', v_deadline, 'bonus_reserved_cents', v_reserve, 'bonus_target_views', a.bonus_target_views);
end $$;

-- El creador pega el enlace de la publicación (tras la aprobación del borrador).
create or replace function public.submit_publication(p_creator uuid, p_video uuid, p_url text, p_platform public.platform, p_external_id text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v public.campaign_videos; v_url text := trim(coalesce(p_url, ''));
begin
  select * into v from public.campaign_videos where id = p_video for update;
  if not found or v.creator_id <> p_creator then raise exception 'Vídeo no encontrado.' using hint = 'not_found'; end if;
  if v.status <> 'approved' then raise exception 'Primero tienen que aprobar el borrador; después lo publicas y pegas aquí el enlace.' using hint = 'not_approved'; end if;
  if v.publication_status = 'verified' then raise exception 'La publicación de este vídeo ya está verificada.' using hint = 'already_verified'; end if;
  if v.publication_status = 'removed' then raise exception 'Este vídeo se retiró de la red. Escríbenos si es un error.' using hint = 'removed'; end if;
  if v_url !~* '^https://' or length(v_url) > 400 then raise exception 'Pega el enlace completo del vídeo publicado (https://…).' using hint = 'bad_url'; end if;
  if p_platform is null or p_platform = 'facebook' then raise exception 'El enlace tiene que ser de TikTok, Instagram o YouTube.' using hint = 'bad_platform'; end if;
  if exists (select 1 from public.campaign_videos x where x.published_url = v_url and x.id <> v.id and x.publication_status in ('submitted', 'verified')) then
    raise exception 'Ese enlace ya está usado en otro vídeo.' using hint = 'duplicate_url';
  end if;
  update public.campaign_videos
    set published_url = v_url, platform = p_platform, external_id = nullif(trim(p_external_id), ''), publication_status = 'submitted',
        publication_submitted_at = now(), verification = null, verification_note = null, verified_by = null, missing_checks = 0
    where id = v.id;
  perform public.log_activity(p_creator, 'video.publication_submitted', 'campaign', v.campaign_id::text, jsonb_build_object('video', v.id, 'url', v_url));
  return jsonb_build_object('campaign_id', v.campaign_id, 'late', v.publish_deadline_at is not null and v.publish_deadline_at < now());
end $$;

-- Resultado de la verificación del enlace: automática ('system', con Apify) o manual ('org' / 'admin').
-- Con pay_on = 'publication', verificar = pagar (en la misma transacción).
create or replace function public.verify_publication(p_video uuid, p_actor uuid, p_by text, p_ok boolean, p_checks jsonb, p_note text, p_published_at timestamptz)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v public.campaign_videos; v_pay jsonb;
begin
  if p_by not in ('system', 'org', 'admin') then raise exception 'Actor no válido.'; end if;
  select * into v from public.campaign_videos where id = p_video;
  if not found then raise exception 'Vídeo no encontrado.' using hint = 'not_found'; end if;
  perform 1 from public.organizations where id = (select org_id from public.campaigns where id = v.campaign_id) for update;
  perform 1 from public.campaigns where id = v.campaign_id for update;
  select * into v from public.campaign_videos where id = p_video for update;
  if v.status <> 'approved' then raise exception 'Este vídeo no está aprobado.' using hint = 'not_approved'; end if;
  if v.publication_status = 'verified' then raise exception 'La publicación ya está verificada.' using hint = 'already_verified'; end if;
  if v.publication_status not in ('submitted', 'failed') or v.published_url is null then
    raise exception 'El creador todavía no ha pegado el enlace de la publicación.' using hint = 'no_link';
  end if;
  -- La verificación automática solo actúa sobre enlaces pendientes (no deshace una decisión manual).
  if p_by = 'system' and v.publication_status <> 'submitted' then return jsonb_build_object('skipped', true); end if;
  if p_ok then
    -- Primero el pago (un vídeo verificado siempre está pagado: CHECK videos_values). Sin pago previo solo puede
    -- estar si se aprobó con pay_on = 'publication'.
    if v.earning_id is null then
      v_pay := public.pay_video(v.id, p_actor);
    end if;
    update public.campaign_videos
      set publication_status = 'verified', verified_at = now(), verified_by = p_actor, verification = coalesce(p_checks, verification),
          verification_note = nullif(trim(p_note), ''), published_at = coalesce(p_published_at, published_at, publication_submitted_at), missing_checks = 0
      where id = v.id;
  else
    if coalesce(trim(p_note), '') = '' then raise exception 'Indica qué falla: lo verá el creador.' using hint = 'no_reason'; end if;
    update public.campaign_videos
      set publication_status = 'failed', verification = coalesce(p_checks, verification), verification_note = trim(p_note), verified_by = p_actor, verified_at = null
      where id = v.id;
  end if;
  perform public.log_activity(p_actor, case when p_ok then 'video.publication_verified_by_' else 'video.publication_failed_by_' end || p_by,
                              'campaign', v.campaign_id::text, jsonb_build_object('video', v.id, 'note', p_note, 'paid', v_pay is not null));
  return jsonb_build_object('creator_id', v.creator_id, 'campaign_id', v.campaign_id, 'ok', p_ok, 'paid', v_pay is not null, 'price_cents', v.price_cents);
end $$;

-- Medición de un vídeo publicado (Apify o a mano). Dos mediciones seguidas sin encontrarlo (o una manual) = retirado.
create or replace function public.record_video_metrics(p_video uuid, p_found boolean, p_views bigint, p_likes bigint, p_comments bigint, p_shares bigint,
                                                       p_source text, p_raw jsonb, p_actor uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v public.campaign_videos; v_base timestamptz; v_removed boolean := false;
begin
  if p_source not in ('apify', 'manual') then raise exception 'Origen no válido.'; end if;
  if p_found and (p_views is null or p_views < 0) then raise exception 'Indica las views.' using hint = 'no_views'; end if;
  select * into v from public.campaign_videos where id = p_video for update;
  if not found then raise exception 'Vídeo no encontrado.' using hint = 'not_found'; end if;
  if v.status <> 'approved' or v.published_url is null then raise exception 'Este vídeo no está publicado.' using hint = 'not_published'; end if;
  insert into public.video_metrics (video_id, found, views, likes, comments, shares, source, created_by, raw)
  values (v.id, p_found, p_views, p_likes, p_comments, p_shares, p_source, (select id from public.profiles where id = p_actor), p_raw);
  v_base := coalesce(v.published_at, v.verified_at);
  if p_found then
    update public.campaign_videos
      set views = least(p_views, 2147483647)::int, likes = p_likes, comments = p_comments, shares = p_shares,
          views_measured_at = now(), missing_checks = 0,
          views_7d = case when views_7d is null and v_base is not null and now() >= v_base + interval '7 days' then p_views else views_7d end,
          views_30d = case when views_30d is null and v_base is not null and now() >= v_base + interval '30 days' then p_views else views_30d end
      where id = v.id;
  else
    v_removed := v.publication_status = 'verified' and (p_source = 'manual' or v.missing_checks + 1 >= 2);
    update public.campaign_videos
      set missing_checks = missing_checks + 1,
          publication_status = case when v_removed then 'removed' else publication_status end,
          removed_at = case when v_removed then now() else removed_at end
      where id = v.id;
    if v_removed then
      perform public.log_activity(p_actor, 'video.removed_detected', 'campaign', v.campaign_id::text, jsonb_build_object('video', v.id, 'source', p_source));
    end if;
  end if;
  return jsonb_build_object('video_id', v.id, 'found', p_found, 'removed', v_removed, 'creator_id', v.creator_id, 'campaign_id', v.campaign_id);
end $$;

-- ---------- Bonus a 30 días ----------
-- Idempotente: se llama a diario para cada vídeo con bonus reservado o pendiente.
--   objetivo alcanzado → movimiento 'bonus' pendiente + cargo a la organización (misma transacción)
--   día bonus_day con medición reciente y vídeo publicado → pendiente pasa a disponible (granted)
--   día bonus_day sin llegar al objetivo → missed (se libera la reserva)
--   vídeo anulado o retirado → void (el pendiente se cancela y se devuelve su cargo)
create or replace function public.evaluate_video_bonus(p_video uuid, p_actor uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v public.campaign_videos;
  c public.campaigns;
  o public.organizations;
  e public.earnings;
  v_day int := greatest(1, coalesce(public.campaign_setting('bonus_day', '30')::int, 30));
  v_base timestamptz;
  v_balance bigint;
  v_name text;
  v_earning uuid;
  v_ref jsonb;
  v_measured_ok boolean;
begin
  select * into v from public.campaign_videos where id = p_video;
  if not found then raise exception 'Vídeo no encontrado.' using hint = 'not_found'; end if;
  select * into o from public.organizations where id = (select org_id from public.campaigns where id = v.campaign_id) for update;
  select * into c from public.campaigns where id = v.campaign_id for update;
  select * into v from public.campaign_videos where id = p_video for update;
  if v.bonus_status is null or v.bonus_status not in ('reserved', 'pending') then
    return jsonb_build_object('result', 'skipped', 'bonus_status', v.bonus_status);
  end if;

  -- El movimiento del bonus lo pudo tocar el admin a mano: se respeta.
  if v.bonus_earning_id is not null then
    select * into e from public.earnings where id = v.bonus_earning_id;
    if e.status = 'cancelled' then
      update public.campaign_videos set bonus_status = 'void', bonus_evaluated_at = now(), bonus_note = 'Bonus anulado por Viralizamos.' where id = v.id;
      return jsonb_build_object('result', 'void');
    elsif e.status in ('available', 'paid') then
      update public.campaign_videos set bonus_status = 'granted', bonus_evaluated_at = now() where id = v.id;
      return jsonb_build_object('result', 'granted');
    end if;
  end if;

  -- 1. Vídeo anulado o retirado de la red antes del día bonus_day: sin bonus.
  if v.status <> 'approved' or v.publication_status = 'removed' then
    if v.bonus_earning_id is not null then
      perform public.set_earning_status(v.bonus_earning_id, 'cancelled', p_actor,
        case when v.status <> 'approved' then 'El vídeo se anuló' else format('El vídeo dejó de estar publicado antes del día %s', v_day) end);
    end if;
    update public.campaign_videos set bonus_status = 'void', bonus_evaluated_at = now(),
      bonus_note = case when v.status <> 'approved' then 'Vídeo anulado: sin bonus.' else format('El vídeo dejó de estar publicado antes del día %s: sin bonus.', v_day) end
      where id = v.id;
    return jsonb_build_object('result', 'void', 'creator_id', v.creator_id, 'campaign_id', v.campaign_id);
  end if;

  -- 2. Sin publicación verificada: espera; si pasa demasiado tiempo, se pierde.
  v_base := coalesce(v.published_at, v.verified_at);
  if v.publication_status <> 'verified' or v_base is null then
    if v.decided_at < now() - make_interval(days => v_day + 30) then
      update public.campaign_videos set bonus_status = 'missed', bonus_evaluated_at = now(), bonus_note = 'La publicación no se verificó a tiempo.' where id = v.id;
      return jsonb_build_object('result', 'missed', 'creator_id', v.creator_id, 'campaign_id', v.campaign_id);
    end if;
    return jsonb_build_object('result', 'waiting_publication');
  end if;

  -- 3. Objetivo alcanzado: bonus pendiente + cargo a la organización (la reserva pasa a gastado).
  if v.bonus_status = 'reserved' and coalesce(v.views, 0) >= v.bonus_target_views then
    select coalesce(sum(amount_cents), 0) into v_balance from public.org_transactions where org_id = o.id;
    if v_balance + o.credit_limit_cents - v.bonus_reserved_cents < 0 then
      raise exception 'La organización no tiene saldo para el bonus: quedan % y el bonus es de %.', public.fmt_eur(v_balance), public.fmt_eur(v.bonus_reserved_cents)
        using hint = 'insufficient_balance';
    end if;
    select display_name into v_name from public.creators where user_id = v.creator_id;
    insert into public.earnings (creator_id, kind, amount_cents, campaign_name, campaign_id, sound, description, status, video_id, cost_bearer, created_by)
    values (v.creator_id, 'bonus', v.bonus_reserved_cents, c.name, c.id,
            case when c.song_title is not null then trim(coalesce(c.artist_name, '') || ' – ' || c.song_title) end,
            format('Bonus por views · %s views (objetivo %s)', v.views, v.bonus_target_views), 'pending', v.id, 'org', p_actor)
    returning id into v_earning;
    insert into public.org_transactions (org_id, kind, amount_cents, reason, campaign_id, earning_id, budget_used_cents, created_by)
    values (o.id, 'charge', -v.bonus_reserved_cents, 'Bonus por views de ' || coalesce(v_name, 'creador'), c.id, v_earning, v.bonus_reserved_cents, p_actor);
    v_ref := public.create_referral_commission(v_earning, p_actor);
    update public.campaign_videos set bonus_status = 'pending', bonus_earning_id = v_earning, bonus_evaluated_at = now(), bonus_note = null where id = v.id;
    perform public.log_activity(p_actor, 'bonus.reached', 'campaign', c.id::text,
                                jsonb_build_object('video', v.id, 'earning', v_earning, 'cents', v.bonus_reserved_cents, 'views', v.views, 'target', v.bonus_target_views, 'referral', v_ref));
    select * into v from public.campaign_videos where id = p_video;
  end if;

  -- 4. Día bonus_day: hace falta una medición reciente que confirme que sigue publicado.
  if now() < v_base + make_interval(days => v_day) then
    return jsonb_build_object('result', case when v.bonus_status = 'pending' then 'pending' else 'waiting' end,
                              'creator_id', v.creator_id, 'campaign_id', v.campaign_id, 'earning_id', v.bonus_earning_id);
  end if;
  v_measured_ok := v.views_measured_at is not null and v.views_measured_at >= v_base + make_interval(days => v_day - 1) and v.missing_checks = 0;
  if not v_measured_ok then
    if v.bonus_status = 'reserved' and now() >= v_base + make_interval(days => v_day + 15) then
      update public.campaign_videos set bonus_status = 'missed', bonus_evaluated_at = now(),
        bonus_note = format('No se pudieron medir las views a los %s días.', v_day) where id = v.id;
      return jsonb_build_object('result', 'missed', 'creator_id', v.creator_id, 'campaign_id', v.campaign_id);
    end if;
    return jsonb_build_object('result', 'waiting_measure');
  end if;
  if v.bonus_status = 'pending' then
    perform public.set_earning_status(v.bonus_earning_id, 'available', p_actor, format('Bonus confirmado: el vídeo sigue publicado a los %s días', v_day));
    update public.campaign_videos set bonus_status = 'granted', bonus_evaluated_at = now() where id = v.id;
    return jsonb_build_object('result', 'granted', 'creator_id', v.creator_id, 'campaign_id', v.campaign_id, 'cents', v.bonus_reserved_cents);
  end if;
  update public.campaign_videos set bonus_status = 'missed', bonus_evaluated_at = now(),
    bonus_note = format('%s views a los %s días; el objetivo era %s.', coalesce(v.views, 0), v_day, v.bonus_target_views) where id = v.id;
  return jsonb_build_object('result', 'missed', 'creator_id', v.creator_id, 'campaign_id', v.campaign_id);
end $$;

-- ---------- Resumen de dinero del creador: también lo que está en camino ----------
create or replace function public.creator_money_summary(p_creator uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  if not (public.is_service() or public.is_admin() or p_creator = auth.uid()) then
    raise exception 'Sin permiso.' using errcode = '42501';
  end if;
  select jsonb_build_object(
    'generated_cents', coalesce(sum(amount_cents) filter (where status <> 'cancelled'), 0),
    'available_cents', coalesce(sum(amount_cents) filter (where status = 'available' and payout_id is null), 0),
    'reserved_cents', coalesce(sum(amount_cents) filter (where status = 'available' and payout_id is not null), 0),
    'pending_cents', coalesce(sum(amount_cents) filter (where status = 'pending'), 0),
    'pending_bonus_cents', coalesce(sum(amount_cents) filter (where status = 'pending' and kind = 'bonus'), 0),
    'paid_gross_cents', coalesce(sum(amount_cents) filter (where status = 'paid'), 0),
    'bonus_cents', coalesce(sum(amount_cents) filter (where kind = 'bonus' and status <> 'cancelled'), 0)
  ) into r
  from public.earnings where creator_id = p_creator;
  r := r || (
    select jsonb_build_object(
      'paid_net_cents', coalesce(sum(coalesce(net_cents, amount_cents)) filter (where status = 'paid'), 0),
      'requested_net_cents', coalesce(sum(coalesce(net_cents, amount_cents)) filter (where status in ('requested', 'invoice_received')), 0),
      'requested_gross_cents', coalesce(sum(amount_cents) filter (where status in ('requested', 'invoice_received')), 0),
      'open_payouts', count(*) filter (where status in ('requested', 'invoice_received'))
    ) from public.payouts where creator_id = p_creator);
  return r || (
    select jsonb_build_object(
      -- Borradores en revisión (al precio acordado), aprobados que se pagan al verificar la publicación y bonus reservados.
      'in_review_cents', coalesce(sum(a.agreed_cents) filter (where v.status = 'submitted' and a.status = 'accepted'), 0),
      'in_review_videos', count(*) filter (where v.status = 'submitted' and a.status = 'accepted'),
      'awaiting_publication_cents', coalesce(sum(v.price_cents) filter (where v.status = 'approved' and v.earning_id is null), 0),
      'bonus_possible_cents', coalesce(sum(v.bonus_reserved_cents) filter (where v.status = 'approved' and v.bonus_status = 'reserved'), 0)
    ) from public.campaign_videos v left join public.campaign_applications a on a.id = v.application_id where v.creator_id = p_creator);
end $$;

-- ---------- Conciliación diaria (#222) ----------
-- Devuelve las diferencias encontradas (vacío = todo cuadra). Solo lectura.
create or replace function public.reconciliation_report()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_issues jsonb := '[]'::jsonb;
begin
  if not (public.is_service() or public.is_admin()) then raise exception 'Sin permiso.' using errcode = '42501'; end if;
  -- Cobros cuyo importe no coincide con los movimientos reservados.
  v_issues := v_issues || coalesce((select jsonb_agg(jsonb_build_object('type', 'payout_amount', 'payout_id', p.id, 'amount_cents', p.amount_cents, 'earnings_cents', s.total))
    from public.payouts p join lateral (select coalesce(sum(e.amount_cents), 0) as total from public.earnings e where e.payout_id = p.id) s on true
    where p.status <> 'rejected' and p.amount_cents <> s.total), '[]'::jsonb);
  -- Cobros pagados con movimientos sin marcar como pagados.
  v_issues := v_issues || coalesce((select jsonb_agg(jsonb_build_object('type', 'payout_paid_earnings', 'payout_id', p.id))
    from public.payouts p where p.status = 'paid' and exists (select 1 from public.earnings e where e.payout_id = p.id and e.status <> 'paid')), '[]'::jsonb);
  -- Movimientos de vídeo o bonus a cargo de la organización cuya bolsa consumida no coincide con el importe
  -- (vivos: importe; cancelados: 0). Se compara budget_used_cents: los cargos del modelo antiguo incluían comisión.
  v_issues := v_issues || coalesce((select jsonb_agg(jsonb_build_object('type', 'earning_charge', 'earning_id', e.id, 'kind', e.kind, 'status', e.status, 'amount_cents', e.amount_cents, 'charged_cents', s.used))
    from public.earnings e join lateral (select coalesce(sum(t.budget_used_cents), 0) as used, count(*) as n from public.org_transactions t where t.earning_id = e.id) s on true
    where (e.kind = 'video' or (e.kind = 'bonus' and e.cost_bearer = 'org'))
      and s.used <> case when e.status = 'cancelled' then 0 else e.amount_cents end), '[]'::jsonb);
  -- Vídeos aprobados sin pago cuando el abono es al aprobar, o verificados sin pago.
  v_issues := v_issues || coalesce((select jsonb_agg(jsonb_build_object('type', 'video_unpaid', 'video_id', v.id, 'publication_status', v.publication_status))
    from public.campaign_videos v
    where v.status = 'approved' and v.earning_id is null and (public.video_pay_on() = 'approval' or v.publication_status = 'verified')), '[]'::jsonb);
  -- Organizaciones por debajo de su límite de crédito.
  v_issues := v_issues || coalesce((select jsonb_agg(jsonb_build_object('type', 'org_negative', 'org_id', o.id, 'name', o.name, 'balance_cents', b.balance, 'credit_limit_cents', o.credit_limit_cents))
    from public.organizations o join lateral (select coalesce(sum(t.amount_cents), 0) as balance from public.org_transactions t where t.org_id = o.id) b on true
    where b.balance + o.credit_limit_cents < 0), '[]'::jsonb);
  -- Campañas que han gastado más que su bolsa.
  v_issues := v_issues || coalesce((select jsonb_agg(jsonb_build_object('type', 'campaign_overspent', 'campaign_id', c.id, 'name', c.name, 'budget_cents', c.budget_cents, 'spent_cents', public.campaign_spent(c.id)))
    from public.campaigns c where c.budget_cents is not null and public.campaign_spent(c.id) > c.budget_cents), '[]'::jsonb);
  return jsonb_build_object('ok', jsonb_array_length(v_issues) = 0, 'issues', v_issues, 'checked_at', now());
end $$;

-- ---------- Privilegios ----------
-- Las nuevas funciones solo las ejecuta la service role (privilegios por defecto); campaign_budget y
-- creator_money_summary conservan sus grants (create or replace no los cambia).
revoke execute on function public.campaign_setting(text, text), public.video_pay_on(), public.url_platform(text), public.creator_reference_median(uuid, public.platform),
  public.set_application_bonus_target(), public.campaign_committed(uuid, uuid), public.campaign_bonus_charged(uuid), public.pay_video(uuid, uuid),
  public.submit_publication(uuid, uuid, text, public.platform, text), public.verify_publication(uuid, uuid, text, boolean, jsonb, text, timestamptz),
  public.record_video_metrics(uuid, boolean, bigint, bigint, bigint, bigint, text, jsonb, uuid), public.evaluate_video_bonus(uuid, uuid),
  public.reconciliation_report() from public, anon, authenticated;
grant execute on function public.campaign_setting(text, text), public.video_pay_on(), public.url_platform(text), public.creator_reference_median(uuid, public.platform),
  public.campaign_committed(uuid, uuid), public.campaign_bonus_charged(uuid), public.pay_video(uuid, uuid),
  public.submit_publication(uuid, uuid, text, public.platform, text), public.verify_publication(uuid, uuid, text, boolean, jsonb, text, timestamptz),
  public.record_video_metrics(uuid, boolean, bigint, bigint, bigint, bigint, text, jsonb, uuid), public.evaluate_video_bonus(uuid, uuid),
  public.reconciliation_report() to service_role;
