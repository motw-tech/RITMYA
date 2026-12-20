-- Bloque 6b (petición de Joan del 18/12/2026; regla de plazos decidida por Marco el 20/12/2026).
-- Colaboraciones directas (campañas kind = 'macro', de un solo creador), con pasos que aprueba el artista:
--   · Macroinfluencer (collab_type 'macro'): borrador (24 h) → publicar (24 h).
--   · Creador de contenido de música (collab_type 'music'): guion (24 h) → borrador (24 h) → publicar (24 h).
-- Cada paso tiene 24 h desde que empieza (al aceptar la propuesta, o al aprobar el artista el paso anterior). Mientras
-- el artista revisa un paso, no corre plazo. Si pide cambios, el creador tiene otras 24 h.
-- Plazos: aviso al creador 4 h antes; al vencer, el artista elige darle 24 h más (una vez por paso) o cancelar sin
-- coste (recupera la reserva); si no hace nada en 24 h, la colaboración se cancela sola.
-- Las colaboraciones ya aceptadas antes de esto (collab_type nulo) siguen como hasta ahora: publicar directamente.
-- Además: una propuesta macro sin plazo ya se puede aceptar pasadas 24 h (accept_counter la rechazaba, LOG-2) y el
-- recordatorio de entrega general deja de salir en las colaboraciones con pasos (tienen el suyo).

create or replace function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text)
returns void language plpgsql as $$
declare v_def text := replace(pg_get_functiondef(p_fn), E'\r', '');
begin
  p_old := replace(p_old, E'\r', '');
  p_new := replace(p_new, E'\r', '');
  if position(p_new in v_def) > 0 then return; end if;
  if position(p_old in v_def) = 0 then
    raise exception 'patch_fn: no encuentro el texto a sustituir en %', p_fn;
  end if;
  execute replace(v_def, p_old, p_new);
end $$;

-- ---------- Columnas ----------
alter table public.campaigns add column if not exists collab_type text;
alter table public.campaigns drop constraint if exists campaigns_collab_type_check;
alter table public.campaigns add constraint campaigns_collab_type_check
  check (collab_type is null or (kind = 'macro' and collab_type in ('macro', 'music')));
comment on column public.campaigns.collab_type is 'Colaboración directa con pasos: macro (borrador → publicar) o music (guion → borrador → publicar). Nulo: sin pasos.';

alter table public.campaign_applications add column if not exists collab_stage text;
alter table public.campaign_applications add column if not exists stage_due_at timestamptz;
alter table public.campaign_applications add column if not exists stage_warned_at timestamptz;
alter table public.campaign_applications add column if not exists stage_expired_at timestamptz;
alter table public.campaign_applications add column if not exists stage_extended boolean not null default false;
alter table public.campaign_applications drop constraint if exists campaign_applications_collab_stage_check;
alter table public.campaign_applications add constraint campaign_applications_collab_stage_check
  check (collab_stage is null or collab_stage in ('script', 'draft', 'publish'));
comment on column public.campaign_applications.collab_stage is 'Paso en curso de una colaboración directa: script (guion), draft (borrador) o publish (publicar).';
comment on column public.campaign_applications.stage_due_at is 'Fin del plazo del paso en curso (24 h). Nulo mientras el artista revisa lo enviado.';
comment on column public.campaign_applications.stage_expired_at is 'Cuándo venció el plazo sin entrega: el artista decide (24 h más o cancelar); sin respuesta en 24 h, se cancela.';
comment on column public.campaign_applications.stage_extended is 'Ya se le dieron 24 h más en este paso (solo una vez por paso).';
create index if not exists campaign_applications_stage_due_idx on public.campaign_applications (stage_due_at) where stage_due_at is not null;

-- ---------- Guiones y borradores ----------
create table if not exists public.collab_steps (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.campaign_applications (id) on delete cascade,
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  creator_id uuid not null references public.creators (user_id) on delete cascade,
  kind text not null check (kind in ('script', 'draft')),
  body text check (body is null or char_length(body) <= 5000),
  file_path text,
  status text not null default 'submitted' check (status in ('submitted', 'approved', 'changes')),
  org_comment text check (org_comment is null or char_length(org_comment) <= 2000),
  decided_by uuid references public.profiles (id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  check ((kind = 'script' and body is not null) or (kind = 'draft' and file_path is not null))
);
comment on table public.collab_steps is 'Guiones y borradores de las colaboraciones directas; los aprueba el artista antes del paso siguiente.';
create index if not exists collab_steps_application_idx on public.collab_steps (application_id, created_at desc);
create unique index if not exists collab_steps_one_pending on public.collab_steps (application_id) where status = 'submitted';
alter table public.collab_steps enable row level security;
-- Como los vídeos: el creador ve los suyos y el admin todos; el artista los lee desde el servidor (comprueba su equipo).
drop policy if exists "collab steps: read" on public.collab_steps;
create policy "collab steps: read" on public.collab_steps for select to authenticated
  using (creator_id = (select auth.uid()) or (select public.is_admin()));
revoke insert, update, delete on public.collab_steps from anon, authenticated;

-- ---------- Arranque del primer paso al aceptar ----------
create or replace function public.campaign_applications_collab_stage()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_type text;
begin
  if new.status = 'accepted' and old.status is distinct from 'accepted' and new.collab_stage is null then
    select collab_type into v_type from public.campaigns where id = new.campaign_id;
    if v_type is not null then
      new.collab_stage := case v_type when 'music' then 'script' else 'draft' end;
      new.stage_due_at := now() + interval '24 hours';
      new.stage_warned_at := null; new.stage_expired_at := null; new.stage_extended := false;
    end if;
  elsif new.status <> 'accepted' and new.stage_due_at is not null then
    new.stage_due_at := null;
  end if;
  return new;
end $$;
revoke all on function public.campaign_applications_collab_stage() from public, anon, authenticated;
drop trigger if exists campaign_applications_collab_stage on public.campaign_applications;
create trigger campaign_applications_collab_stage before update of status on public.campaign_applications
  for each row execute function public.campaign_applications_collab_stage();

-- ---------- El enlace solo se pega en el paso «publicar» ----------
create or replace function public.campaign_videos_collab_gate()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_stage text;
begin
  if new.application_id is null then return new; end if;
  select collab_stage into v_stage from public.campaign_applications where id = new.application_id;
  if v_stage is not null and v_stage <> 'publish' then
    raise exception 'Antes de publicar, el artista tiene que aprobar tu %.', case v_stage when 'script' then 'guion' else 'borrador' end
      using hint = 'collab_stage', errcode = '23514';
  end if;
  return new;
end $$;
revoke all on function public.campaign_videos_collab_gate() from public, anon, authenticated;
drop trigger if exists campaign_videos_collab_gate on public.campaign_videos;
create trigger campaign_videos_collab_gate before insert on public.campaign_videos
  for each row execute function public.campaign_videos_collab_gate();

-- Publicado: el plazo de publicar queda cumplido.
create or replace function public.campaign_videos_collab_published()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.campaign_applications
     set stage_due_at = null, stage_warned_at = null, stage_expired_at = null
   where id = new.application_id and collab_stage = 'publish' and stage_due_at is not null;
  return new;
end $$;
revoke all on function public.campaign_videos_collab_published() from public, anon, authenticated;
drop trigger if exists campaign_videos_collab_published on public.campaign_videos;
create trigger campaign_videos_collab_published after insert on public.campaign_videos
  for each row when (new.application_id is not null) execute function public.campaign_videos_collab_published();

-- ---------- El creador envía el guion o el borrador ----------
create or replace function public.submit_collab_step(p_creator uuid, p_campaign uuid, p_kind text, p_body text, p_file_path text)
returns uuid language plpgsql security definer set search_path = public as $$
declare a public.campaign_applications; c public.campaigns; v_id uuid;
begin
  select * into a from public.campaign_applications where campaign_id = p_campaign and creator_id = p_creator for update;
  if not found or a.status <> 'accepted' then raise exception 'Esta colaboración ya no está activa.' using hint = 'not_active'; end if;
  select * into c from public.campaigns where id = p_campaign;
  if c.status not in ('approved', 'active') then raise exception 'Esta colaboración ya no está activa.' using hint = 'not_active'; end if;
  if a.collab_stage is distinct from p_kind then
    raise exception 'Ahora no toca enviar esto.' using hint = 'stage_mismatch';
  end if;
  if exists (select 1 from public.collab_steps s where s.application_id = a.id and s.status = 'submitted') then
    raise exception 'Ya has enviado uno: espera a que el artista lo revise.' using hint = 'step_pending';
  end if;
  if p_kind = 'script' and char_length(coalesce(trim(p_body), '')) < 20 then
    raise exception 'Escribe el guion (al menos unas líneas).' using hint = 'invalid';
  end if;
  if p_kind = 'draft' and (p_file_path is null or p_file_path not like p_creator::text || '/videos/%' or p_file_path like '%..%') then
    raise exception 'Sube el vídeo del borrador.' using hint = 'invalid';
  end if;
  insert into public.collab_steps (application_id, campaign_id, creator_id, kind, body, file_path)
  values (a.id, p_campaign, p_creator, p_kind, case when p_kind = 'script' then trim(p_body) else nullif(trim(p_body), '') end,
          case when p_kind = 'draft' then p_file_path end)
  returning id into v_id;
  update public.campaign_applications set stage_due_at = null, stage_warned_at = null, stage_expired_at = null where id = a.id;
  perform public.log_activity(p_creator, 'collab.' || p_kind || '_submitted', 'campaign', p_campaign::text, jsonb_build_object('step', v_id));
  return v_id;
end $$;

-- ---------- El artista aprueba o pide cambios ----------
create or replace function public.decide_collab_step(p_step uuid, p_actor uuid, p_approve boolean, p_comment text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare s public.collab_steps; a public.campaign_applications; v_next text;
begin
  select * into s from public.collab_steps where id = p_step for update;
  if not found then raise exception 'No encontrado.' using hint = 'not_found'; end if;
  if s.status <> 'submitted' then raise exception 'Ya está revisado.' using hint = 'decided'; end if;
  select * into a from public.campaign_applications where id = s.application_id for update;
  if a.status <> 'accepted' then raise exception 'Esta colaboración ya no está activa.' using hint = 'not_active'; end if;
  if not p_approve and char_length(coalesce(trim(p_comment), '')) < 3 then
    raise exception 'Explica qué cambiar: se lo enviamos al creador.' using hint = 'no_comment';
  end if;
  update public.collab_steps set status = case when p_approve then 'approved' else 'changes' end,
         org_comment = nullif(trim(p_comment), ''), decided_by = p_actor, decided_at = now()
   where id = s.id;
  if p_approve then
    v_next := case s.kind when 'script' then 'draft' else 'publish' end;
    update public.campaign_applications
       set collab_stage = v_next, stage_due_at = now() + interval '24 hours', stage_warned_at = null, stage_expired_at = null, stage_extended = false
     where id = a.id;
  else
    v_next := s.kind;
    update public.campaign_applications
       set stage_due_at = now() + interval '24 hours', stage_warned_at = null, stage_expired_at = null
     where id = a.id;
  end if;
  perform public.log_activity(p_actor, 'collab.' || s.kind || case when p_approve then '_approved' else '_changes' end, 'campaign',
                              s.campaign_id::text, jsonb_build_object('step', s.id));
  return jsonb_build_object('application_id', a.id, 'campaign_id', s.campaign_id, 'creator_id', s.creator_id, 'kind', s.kind, 'stage', v_next);
end $$;

-- ---------- Plazo vencido: 24 h más (una vez por paso) ----------
create or replace function public.extend_collab_stage(p_application uuid, p_actor uuid)
returns timestamptz language plpgsql security definer set search_path = public as $$
declare a public.campaign_applications; v_due timestamptz := now() + interval '24 hours';
begin
  select * into a from public.campaign_applications where id = p_application for update;
  if not found or a.status <> 'accepted' or a.collab_stage is null then raise exception 'Esta colaboración ya no está activa.' using hint = 'not_active'; end if;
  if a.stage_expired_at is null then raise exception 'El plazo aún no ha vencido.' using hint = 'not_expired'; end if;
  if a.stage_extended then raise exception 'Ya le diste 24 h más en este paso: ahora solo puedes cancelar.' using hint = 'already_extended'; end if;
  update public.campaign_applications set stage_due_at = v_due, stage_extended = true, stage_warned_at = null, stage_expired_at = null where id = a.id;
  perform public.log_activity(p_actor, 'collab.extended', 'campaign', a.campaign_id::text, jsonb_build_object('stage', a.collab_stage));
  return v_due;
end $$;

-- ---------- Tarea horaria: aviso 4 h antes, vencimiento y cancelación sola ----------
create or replace function public.collab_deadlines_tick()
returns table (action text, application_id uuid, campaign_id uuid, creator_id uuid, org_id uuid, stage text, due_at timestamptz)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare r record;
begin
  -- 1. Aviso 4 h antes al creador.
  for r in
    update public.campaign_applications a set stage_warned_at = now()
      from public.campaigns c
     where c.id = a.campaign_id and c.status in ('approved', 'active') and a.status = 'accepted'
       and a.stage_due_at is not null and a.stage_due_at > now() and a.stage_due_at <= now() + interval '4 hours'
       and a.stage_warned_at is null
    returning a.id, a.campaign_id, a.creator_id, c.org_id, a.collab_stage, a.stage_due_at
  loop
    action := 'warn'; application_id := r.id; campaign_id := r.campaign_id; creator_id := r.creator_id; org_id := r.org_id; stage := r.collab_stage; due_at := r.stage_due_at;
    return next;
  end loop;
  -- 2. Vencido sin entrega: el artista decide.
  for r in
    update public.campaign_applications a set stage_expired_at = now()
      from public.campaigns c
     where c.id = a.campaign_id and c.status in ('approved', 'active') and a.status = 'accepted'
       and a.stage_due_at is not null and a.stage_due_at <= now() and a.stage_expired_at is null
    returning a.id, a.campaign_id, a.creator_id, c.org_id, a.collab_stage, a.stage_due_at
  loop
    action := 'expire'; application_id := r.id; campaign_id := r.campaign_id; creator_id := r.creator_id; org_id := r.org_id; stage := r.collab_stage; due_at := r.stage_due_at;
    return next;
  end loop;
  -- 3. 24 h después sin decisión del artista: se cancela sin coste (la reserva vuelve a su saldo libre).
  for r in
    select a.id, a.campaign_id, a.creator_id, c.org_id, a.collab_stage, a.stage_due_at, c.status as c_status
      from public.campaign_applications a join public.campaigns c on c.id = a.campaign_id
     where c.status in ('approved', 'active') and a.status = 'accepted'
       and a.stage_expired_at is not null and a.stage_expired_at <= now() - interval '24 hours'
       and a.stage_due_at is not null and a.stage_due_at <= now()
       and not exists (select 1 from public.campaign_videos v where v.campaign_id = c.id and v.status = 'submitted')
     for update of c
  loop
    update public.campaigns set status = 'cancelled',
           closed_reason = 'Plazo vencido sin entrega ni respuesta: colaboración cancelada automáticamente, sin coste.'
     where id = r.campaign_id and status in ('approved', 'active');
    perform public.log_activity(null, 'collab.auto_cancelled', 'campaign', r.campaign_id::text,
                                jsonb_build_object('stage', r.collab_stage, 'from', r.c_status));
    action := 'cancel'; application_id := r.id; campaign_id := r.campaign_id; creator_id := r.creator_id; org_id := r.org_id; stage := r.collab_stage; due_at := r.stage_due_at;
    return next;
  end loop;
end $$;

-- ---------- Propuesta a un macroinfluencer o a un creador de contenido ----------
drop function if exists public.propose_macro_campaign(uuid, uuid, uuid, text, text, public.platform, integer, text, text, date, text);
create or replace function public.propose_macro_campaign(
  p_org uuid,
  p_creator uuid,
  p_actor uuid,
  p_name text,
  p_brief text,
  p_platform public.platform,
  p_videos integer,
  p_song_title text default null,
  p_sound_url text default null,
  p_end_date date default null,
  p_note text default null,
  p_type text default 'macro'
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  o record;
  cr record;
  v_price integer;
  v_total bigint;
  v_free bigint;
  v_id uuid;
  v_now timestamptz := now();
begin
  if p_videos is null or p_videos < 1 then raise exception 'Mínimo 1 vídeo.' using hint = 'invalid'; end if;
  if p_type is null or p_type not in ('macro', 'music') then raise exception 'Tipo de colaboración no válido.' using hint = 'invalid'; end if;

  select id, review_status into o from public.organizations where id = p_org for update;
  if not found then raise exception 'Organización no encontrada.' using hint = 'not_found'; end if;
  if o.review_status is distinct from 'approved' then
    raise exception 'Estamos revisando tu cuenta: podrás proponer en cuanto la aceptemos.' using hint = 'org_not_approved';
  end if;

  -- Lo mismo que para publicar cualquier campaña (A17): datos fiscales y factura pagada o contrato firmado.
  if not coalesce((public.org_billing_status(p_org) ->> 'can_publish')::boolean, false) then
    raise exception 'Para lanzar campañas necesitamos los datos de facturación de tu organización y una factura pagada o un contrato firmado.' using hint = 'billing_required';
  end if;
  select user_id, macro, macro_price_cents, macro_fee_pct, content_creator, fixed_price_cents, review_status into cr
    from public.creators where user_id = p_creator;
  if p_type = 'macro' then
    if not found or not coalesce(cr.macro, false) or cr.macro_price_cents is null or cr.review_status is distinct from 'approved' then
      raise exception 'Este creador ya no está disponible como macroinfluencer.' using hint = 'macro_unavailable';
    end if;
    v_price := cr.macro_price_cents;
  else
    if not found or not coalesce(cr.content_creator, false) or cr.fixed_price_cents is null or cr.review_status is distinct from 'approved' then
      raise exception 'Este creador ya no está disponible como creador de contenido.' using hint = 'macro_unavailable';
    end if;
    v_price := cr.fixed_price_cents;
  end if;
  if not exists (select 1 from public.creator_accounts a where a.creator_id = p_creator and a.platform = p_platform and a.link_status = 'linked') then
    raise exception 'Este creador no tiene vinculada su cuenta en esa red.' using hint = 'account_unlinked';
  end if;

  -- Una sola propuesta sin responder por organización y creador: la segunda de un doble envío se para aquí.
  if exists (
    select 1 from public.campaigns c join public.campaign_applications a on a.campaign_id = c.id
     where c.org_id = p_org and c.kind = 'macro' and c.macro_creator_id = p_creator
       and c.status in ('approved', 'active', 'paused') and a.status = 'countered'
  ) then
    raise exception 'Ya tienes una propuesta sin responder a este creador: espera su respuesta o retírala antes de enviar otra.' using hint = 'macro_pending';
  end if;

  v_total := v_price::bigint * p_videos;
  v_free := public.org_free_cents(p_org);
  if v_free < v_total then
    raise exception 'No tienes saldo libre suficiente.' using hint = 'insufficient_balance';
  end if;

  insert into public.campaigns (org_id, name, kind, macro_creator_id, collab_type, status, budget_cents, max_videos_per_creator, max_creators,
                                platforms, brief, song_title, sound_url, end_date, selection_mode, review_mode, platform_pct,
                                creator_pct, created_by, submitted_by, submitted_at)
  values (p_org, p_name, 'macro', p_creator, p_type, 'approved', v_total, p_videos, 1,
          array[p_platform], p_brief, nullif(p_song_title, ''), nullif(p_sound_url, ''), p_end_date, 'artist', 'artist', 0,
          0, p_actor, p_actor, v_now)
  returning id into v_id;

  insert into public.campaign_applications (campaign_id, creator_id, status, proposed_cents, counter_cents, counter_note, markup_pct,
                                            creator_fee_pct, platform, decided_by, decided_at)
  values (v_id, p_creator, 'countered', v_price, v_price, p_note, 0,
          cr.macro_fee_pct, p_platform, p_actor, v_now);  -- sin comisión propia, la pone campaign_applications_creator_fee

  return v_id;
end $$;

-- ---------- Una propuesta directa no caduca a las 24 h (LOG-2 la bloqueaba sin caducarla) ----------
select pg_temp.patch_fn('public.accept_counter(uuid, uuid, integer)'::regprocedure,
$o$  if a.decided_at is not null
     and a.decided_at + make_interval(hours => public.campaign_hours('counter_hours', 24, 1, 168)) <= now() then$o$,
$n$  if a.decided_at is not null
     and not exists (select 1 from public.campaigns mc where mc.id = p_campaign and mc.kind = 'macro')
     and a.decided_at + make_interval(hours => public.campaign_hours('counter_hours', 24, 1, 168)) <= now() then$n$);

-- ---------- El recordatorio de entrega general no va a las colaboraciones con pasos ----------
create or replace function public.draft_deadline_applications(p_from timestamptz, p_to timestamptz)
returns table (id uuid, campaign_id uuid, creator_id uuid, deadline_at timestamptz)
language sql stable security definer set search_path = public as $$
  select a.id, a.campaign_id, a.creator_id, a.deadline_at
  from public.campaign_applications a
  join public.campaigns c on c.id = a.campaign_id and c.status in ('approved', 'active')
  join public.organizations o on o.id = c.org_id and o.status <> 'paused'
  join public.creators cr on cr.user_id = a.creator_id and cr.review_status = 'approved'
  where a.status = 'accepted' and a.deadline_at is not null and a.deadline_at >= p_from and a.deadline_at <= p_to
    and a.collab_stage is null
    and not exists (select 1 from public.campaign_videos v where v.application_id = a.id and v.status not in ('rejected', 'cancelled'))
  order by a.deadline_at, a.id;
$$;

-- ---------- Privilegios ----------
do $$
declare f text;
begin
  foreach f in array array[
    'public.submit_collab_step(uuid, uuid, text, text, text)',
    'public.decide_collab_step(uuid, uuid, boolean, text)',
    'public.extend_collab_stage(uuid, uuid)',
    'public.collab_deadlines_tick()',
    'public.propose_macro_campaign(uuid, uuid, uuid, text, text, public.platform, integer, text, text, date, text, text)',
    'public.draft_deadline_applications(timestamptz, timestamptz)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
