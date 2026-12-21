-- Respuestas de Marco a las preguntas de Codex (21/12/2026):
--  1. Pausa: los plazos de los pasos de una colaboración se congelan en el momento de la pausa y, al reanudar, el
--     creador tiene exactamente el tiempo que le quedaba (antes: al menos 24 h desde la reanudación). Lo mueve
--     shift_pause_clocks, como el resto de relojes, y se quitan los triggers de «al menos 24 h».
--  4. Publicar no exige saldo previo, factura pagada ni contrato: solo los datos fiscales, y solo pasados 7 días
--     desde el alta (antes: desde la primera campaña). Las organizaciones sin plazo lo tienen desde hoy.
--  5. Anular una aprobación en 48 h también con el vídeo publicado y con el dinero ya pedido o cobrado: la
--     organización recupera el cargo y, si el creador ya lo pidió o cobró, se lo queda y lo asume Ritmya.
--  6. Captación: prueba de la base legal de cada contacto (perfil, de dónde salió el email, cuándo y la base).
--  9. Colaboraciones de varios vídeos: cada vídeo con su guion y su borrador (pieza 1, 2…), 24 h por paso; al vencer
--     sin respuesta se cancela también con entregas parciales (lo aprobado se mantiene, el resto vuelve al saldo libre).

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

-- ---------- 1. Pausa: plazos de los pasos congelados ----------
create or replace function public.shift_pause_clocks(p_campaigns uuid[], p_from timestamptz, p_until timestamptz default now())
returns void language plpgsql security definer set search_path = public as $$
declare v_shift interval;
begin
  if p_from is null or p_campaigns is null or cardinality(p_campaigns) = 0 then return; end if;
  p_until := coalesce(p_until, now());
  v_shift := p_until - p_from;
  if v_shift <= interval '0' then return; end if;
  update public.campaign_applications a
     set deadline_at = greatest(a.deadline_at, least(a.deadline_at + v_shift,
           coalesce(((c.end_date + 1)::timestamp at time zone 'Europe/Madrid'), 'infinity'::timestamptz)))
    from public.campaigns c
   where c.id = a.campaign_id and a.campaign_id = any (p_campaigns) and a.status = 'accepted' and a.deadline_at is not null
     and not exists (select 1 from public.campaign_videos v where v.application_id = a.id and v.status not in ('rejected', 'cancelled', 'changes_requested'));
  update public.campaign_videos v
     set publish_deadline_at = v.publish_deadline_at + v_shift
   where v.campaign_id = any (p_campaigns) and v.status = 'approved' and v.earning_id is null
     and v.publish_deadline_at is not null and coalesce(v.publication_status, 'pending') in ('pending', 'failed');
  update public.campaign_applications a
     set decided_at = case when a.decided_at < p_from then a.decided_at + v_shift
                           when a.decided_at < p_until then p_until else a.decided_at end
   where a.campaign_id = any (p_campaigns) and a.status = 'countered' and a.decided_at is not null;
  update public.campaign_videos v
     set review_from = case when coalesce(v.review_from, v.created_at) < p_from then coalesce(v.review_from, v.created_at) + v_shift
                            when coalesce(v.review_from, v.created_at) < p_until then p_until
                            else coalesce(v.review_from, v.created_at) end
   where v.campaign_id = any (p_campaigns) and v.status = 'submitted';
  -- Pasos de las colaboraciones (pregunta 1 de Codex): el plazo y, si ya había vencido, las 24 h del artista para
  -- decidir, se mueven lo que duró la pausa. Si con eso el plazo vuelve a quedar por delante, deja de estar vencido;
  -- el aviso de «quedan 4 h» se repite solo si vuelve a faltar más que eso.
  update public.campaign_applications a
     set stage_due_at = a.stage_due_at + v_shift,
         stage_expired_at = case when a.stage_expired_at is null or a.stage_due_at + v_shift > p_until then null
                                 else a.stage_expired_at + v_shift end,
         stage_warned_at = case when a.stage_due_at + v_shift > p_until + interval '4 hours' then null else a.stage_warned_at end
   where a.campaign_id = any (p_campaigns) and a.status = 'accepted' and a.collab_stage is not null and a.stage_due_at is not null;
end $$;
revoke all on function public.shift_pause_clocks(uuid[], timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.shift_pause_clocks(uuid[], timestamptz, timestamptz) to service_role;

drop trigger if exists campaigns_collab_resume on public.campaigns;
drop function if exists public.campaigns_collab_resume();
drop trigger if exists organizations_collab_resume on public.organizations;
drop function if exists public.organizations_collab_resume();

-- ---------- 4. Publicar sin pago previo ni contrato; datos fiscales a los 7 días del alta ----------
alter table public.organizations alter column fiscal_due_at set default (now() + interval '7 days');
comment on column public.organizations.fiscal_due_at is
  'Plazo para completar los datos fiscales: 7 días desde el alta (pregunta 4 de Codex, 21/12/2026). Hasta entonces se publica sin ellos.';
update public.organizations o set fiscal_due_at = now() + interval '7 days'
 where o.fiscal_due_at is null and not public.org_fiscal_complete(o);

select pg_temp.patch_fn('public.org_billing_status(uuid)'::regprocedure,
  $o$'can_publish', v_fiscal and (v_paid or v_contract),$o$,
  $n$'can_publish', v_fiscal or o.fiscal_due_at is null or o.fiscal_due_at >= now(),$n$);

do $$
declare f regprocedure; v_n int := 0;
begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname = 'propose_macro_campaign'
              and pg_get_functiondef(p.oid) like '%una factura pagada o un contrato firmado.%' loop
    perform pg_temp.patch_fn(f,
      $o$'Para lanzar campañas necesitamos los datos de facturación de tu organización y una factura pagada o un contrato firmado.'$o$,
      $n$'Han pasado los 7 días: completa los datos de facturación de tu organización (razón social, NIF y dirección) para lanzar campañas.'$n$);
    v_n := v_n + 1;
  end loop;
  if v_n = 0 and exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                          where n.nspname = 'public' and p.proname = 'propose_macro_campaign'
                            and pg_get_functiondef(p.oid) like '%factura pagada o un contrato%') then
    raise exception 'propose_macro_campaign: no encuentro el mensaje de facturación';
  end if;
end $$;

-- ---------- 5. Anular una aprobación en 48 h ----------
create or replace function public.org_reverse_video(p_video uuid, p_actor uuid, p_reason text, p_window_hours int default 48)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v public.campaign_videos; e public.earnings; r jsonb; v_reversed bigint := 0; v_bonus jsonb := null;
begin
  if coalesce(trim(p_reason), '') = '' then raise exception 'Escribe el motivo: se lo enviamos al creador.' using hint = 'no_reason'; end if;
  select * into v from public.campaign_videos where id = p_video;
  if not found then raise exception 'Vídeo no encontrado.' using hint = 'not_found'; end if;
  -- Orden de bloqueo: organización → campaña → vídeo.
  perform 1 from public.organizations where id = (select org_id from public.campaigns where id = v.campaign_id) for update;
  perform 1 from public.campaigns where id = v.campaign_id for update;
  select * into v from public.campaign_videos where id = p_video for update;
  if v.status <> 'approved' then raise exception 'Solo se puede anular un vídeo aprobado.' using hint = 'not_approved'; end if;
  -- Ya no importa que esté publicado (pregunta 5 de Codex): en 48 h la organización puede anular.
  if v.decided_at is null or v.decided_at < now() - make_interval(hours => p_window_hours) then
    raise exception 'Han pasado más de % h desde la aprobación: pide la anulación a Ritmya.', p_window_hours using hint = 'window_closed';
  end if;

  if v.earning_id is null then
    update public.campaign_videos
      set status = 'rejected', org_comment = 'Aprobación anulada por la organización: ' || trim(p_reason),
          publication_status = null, publish_deadline_at = null,
          bonus_status = case when bonus_status in ('reserved', 'pending') then 'void' else bonus_status end,
          bonus_note = case when bonus_status in ('reserved', 'pending') then 'Aprobación anulada: sin bonus.' else bonus_note end,
          bonus_evaluated_at = case when bonus_status in ('reserved', 'pending') then now() else bonus_evaluated_at end
      where id = v.id;
    perform public.log_activity(p_actor, 'video.reversed_by_org', 'campaign', v.campaign_id::text,
                                jsonb_build_object('video', v.id, 'reason', p_reason, 'paid', false, 'price_cents', v.price_cents));
    return jsonb_build_object('creator_id', v.creator_id, 'campaign_id', v.campaign_id, 'paid', false,
                              'amount_cents', coalesce(v.price_cents, 0), 'charge_reversed_cents', 0);
  end if;

  select * into e from public.earnings where id = v.earning_id for update;
  if e.payout_id is null and e.status in ('pending', 'available') then
    -- Aún en su saldo: se cancela el movimiento y se devuelve el cargo (como siempre).
    r := public.set_earning_status(v.earning_id, 'cancelled', p_actor, 'Anulado por la organización: ' || trim(p_reason));
    update public.campaign_videos set org_comment = 'Aprobación anulada por la organización: ' || trim(p_reason) where id = v.id;
    perform public.log_activity(p_actor, 'video.reversed_by_org', 'campaign', v.campaign_id::text,
                                jsonb_build_object('video', v.id, 'reason', p_reason, 'paid', true, 'result', r));
    return r || jsonb_build_object('creator_id', v.creator_id, 'campaign_id', v.campaign_id, 'paid', true, 'kept', false);
  end if;
  if e.status = 'cancelled' then raise exception 'Este movimiento ya está anulado.' using hint = 'cancelled'; end if;

  -- Ya pedido o cobrado: el creador se lo queda, la organización recupera el cargo y la diferencia la asume Ritmya.
  v_reversed := public.reverse_earning_charges(e.id, p_actor, 'Aprobación anulada (lo asume Ritmya): ' || trim(p_reason));
  update public.campaign_videos set status = 'cancelled', org_comment = 'Aprobación anulada por la organización: ' || trim(p_reason)
   where id = v.id;
  if exists (select 1 from public.campaign_videos where id = v.id and bonus_status in ('reserved', 'pending')) then
    v_bonus := public.evaluate_video_bonus(v.id, p_actor);
  end if;
  perform public.log_activity(p_actor, 'video.reversed_by_org', 'campaign', v.campaign_id::text,
                              jsonb_build_object('video', v.id, 'reason', p_reason, 'paid', true, 'kept', true, 'earning_status', e.status,
                                                 'charge_reversed_cents', v_reversed, 'absorbed_cents', e.amount_cents));
  return jsonb_build_object('creator_id', v.creator_id, 'campaign_id', v.campaign_id, 'paid', true, 'kept', true,
                            'amount_cents', e.amount_cents, 'charge_reversed_cents', v_reversed, 'video_cancelled', true,
                            'bonus', v_bonus ->> 'result');
end $$;
revoke all on function public.org_reverse_video(uuid, uuid, text, int) from public, anon, authenticated;
grant execute on function public.org_reverse_video(uuid, uuid, text, int) to service_role;

-- ---------- 6. Captación: prueba de la base legal ----------
alter table public.outreach_leads add column if not exists profile_url text check (profile_url is null or (length(profile_url) <= 300 and profile_url ~ '^https://'));
alter table public.outreach_leads add column if not exists email_source text check (email_source is null or email_source in ('bio', 'manual'));
alter table public.outreach_leads add column if not exists email_found_at timestamptz;
alter table public.outreach_leads add column if not exists legal_basis text not null
  default 'Interés legítimo (art. 6.1.f RGPD): contacto profesional publicado por el propio creador en su perfil público, con baja en un clic en cada correo.'
  check (length(legal_basis) <= 500);
comment on column public.outreach_leads.profile_url is 'Perfil público donde se encontró al creador.';
comment on column public.outreach_leads.email_source is 'De dónde salió el email: publicado en su bio (bio) o añadido a mano (manual).';
comment on column public.outreach_leads.email_found_at is 'Cuándo se vio el email publicado (prueba de la base legal).';
comment on column public.outreach_leads.legal_basis is 'Base legal del contacto (pregunta 6 de Codex, 21/12/2026).';
update public.outreach_leads
   set profile_url = coalesce(profile_url, case when platform = 'instagram' then 'https://www.instagram.com/' else 'https://www.tiktok.com/@' end || handle),
       email_source = coalesce(email_source, case when email is not null then 'bio' end),
       email_found_at = coalesce(email_found_at, case when email is not null then created_at end)
 where profile_url is null or (email is not null and (email_source is null or email_found_at is null));

-- ---------- 9. Colaboraciones de varios vídeos: guion y borrador de cada uno ----------
alter table public.campaign_applications add column if not exists collab_piece integer not null default 1;
alter table public.campaign_applications drop constraint if exists campaign_applications_collab_piece_check;
alter table public.campaign_applications add constraint campaign_applications_collab_piece_check check (collab_piece >= 1);
comment on column public.campaign_applications.collab_piece is 'Vídeo en curso de una colaboración de varios (1, 2…): cada uno con su guion y su borrador.';
alter table public.collab_steps add column if not exists piece integer not null default 1;
alter table public.collab_steps drop constraint if exists collab_steps_piece_check;
alter table public.collab_steps add constraint collab_steps_piece_check check (piece >= 1);
comment on column public.collab_steps.piece is 'De qué vídeo de la colaboración es este guion o borrador (1, 2…).';

create or replace function public.campaign_applications_collab_stage()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_type text;
begin
  if new.status = 'accepted' and old.status is distinct from 'accepted' and new.collab_stage is null then
    select collab_type into v_type from public.campaigns where id = new.campaign_id;
    if v_type is not null then
      new.collab_stage := case v_type when 'music' then 'script' else 'draft' end;
      new.collab_piece := 1;
      new.stage_due_at := now() + interval '24 hours';
      new.stage_warned_at := null; new.stage_expired_at := null; new.stage_extended := false;
    end if;
  elsif new.status <> 'accepted' and new.stage_due_at is not null then
    new.stage_due_at := null;
  end if;
  return new;
end $$;
revoke all on function public.campaign_applications_collab_stage() from public, anon, authenticated;

-- El enlace se pega en el paso «publicar» del vídeo en curso o para reponer uno anterior que se rechazó.
create or replace function public.campaign_videos_collab_gate()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_stage text; v_piece integer; v_live integer;
begin
  if new.application_id is null then return new; end if;
  select collab_stage, collab_piece into v_stage, v_piece from public.campaign_applications where id = new.application_id;
  if v_stage is null or v_stage = 'publish' then return new; end if;
  select count(*) into v_live from public.campaign_videos v
   where v.application_id = new.application_id and v.status in ('submitted', 'approved', 'changes_requested');
  if v_live < v_piece - 1 then return new; end if;
  raise exception 'Antes de publicar, el artista tiene que aprobar tu %.', case v_stage when 'script' then 'guion' else 'borrador' end
    using hint = 'collab_stage', errcode = '23514';
end $$;
revoke all on function public.campaign_videos_collab_gate() from public, anon, authenticated;

-- Publicado el vídeo en curso: si faltan, el siguiente empieza por su guion (música) o su borrador (macro), con 24 h.
create or replace function public.campaign_videos_collab_published()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_qty integer; v_type text; v_piece integer; v_done integer;
begin
  select coalesce(c.max_videos_per_creator, 1), c.collab_type, a.collab_piece into v_qty, v_type, v_piece
    from public.campaign_applications a join public.campaigns c on c.id = a.campaign_id
   where a.id = new.application_id and a.collab_stage = 'publish';
  if not found then return new; end if;
  select count(*) into v_done from public.campaign_videos v
   where v.application_id = new.application_id and v.status in ('submitted', 'approved');
  -- Reposición de un vídeo anterior: el de ahora sigue pendiente, con su plazo.
  if v_done < v_piece then return new; end if;
  if v_piece >= v_qty or v_type is null then
    update public.campaign_applications
       set stage_due_at = null, stage_warned_at = null, stage_expired_at = null
     where id = new.application_id and stage_due_at is not null;
  else
    update public.campaign_applications
       set collab_piece = v_piece + 1, collab_stage = case v_type when 'music' then 'script' else 'draft' end,
           stage_due_at = now() + interval '24 hours', stage_warned_at = null, stage_expired_at = null, stage_extended = false
     where id = new.application_id;
  end if;
  return new;
end $$;
revoke all on function public.campaign_videos_collab_published() from public, anon, authenticated;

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
  insert into public.collab_steps (application_id, campaign_id, creator_id, kind, body, file_path, piece)
  values (a.id, p_campaign, p_creator, p_kind, case when p_kind = 'script' then trim(p_body) else nullif(trim(p_body), '') end,
          case when p_kind = 'draft' then p_file_path end, a.collab_piece)
  returning id into v_id;
  update public.campaign_applications set stage_due_at = null, stage_warned_at = null, stage_expired_at = null where id = a.id;
  perform public.log_activity(p_creator, 'collab.' || p_kind || '_submitted', 'campaign', p_campaign::text, jsonb_build_object('step', v_id, 'piece', a.collab_piece));
  return v_id;
end $$;

-- Tarea horaria: como antes, pero la cancelación automática también con entregas parciales (nunca con un vídeo en
-- revisión): lo aprobado se mantiene y lo que no se entregó vuelve al saldo libre.
create or replace function public.collab_deadlines_tick()
returns table (action text, application_id uuid, campaign_id uuid, creator_id uuid, org_id uuid, stage text, due_at timestamptz)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare r record;
begin
  -- 1. Aviso 4 h antes al creador.
  for r in
    update public.campaign_applications a set stage_warned_at = now()
      from public.campaigns c join public.organizations o on o.id = c.org_id
     where c.id = a.campaign_id and c.status in ('approved', 'active') and o.status <> 'paused' and a.status = 'accepted'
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
      from public.campaigns c join public.organizations o on o.id = c.org_id
     where c.id = a.campaign_id and c.status in ('approved', 'active') and o.status <> 'paused' and a.status = 'accepted'
       and a.stage_due_at is not null and a.stage_due_at <= now() and a.stage_expired_at is null
    returning a.id, a.campaign_id, a.creator_id, c.org_id, a.collab_stage, a.stage_due_at
  loop
    action := 'expire'; application_id := r.id; campaign_id := r.campaign_id; creator_id := r.creator_id; org_id := r.org_id; stage := r.collab_stage; due_at := r.stage_due_at;
    return next;
  end loop;
  -- 3. 24 h después sin decisión del artista: se cancela. Lo ya aprobado se mantiene (y se paga); lo que no se entregó
  --    vuelve al saldo libre. Nunca con un vídeo en revisión: antes lo revisa el artista.
  for r in
    select a.id, a.campaign_id, a.creator_id, c.org_id, a.collab_stage, a.stage_due_at, c.status as c_status,
           exists (select 1 from public.campaign_videos v where v.campaign_id = c.id and v.status = 'approved') as partial
      from public.campaign_applications a
      join public.campaigns c on c.id = a.campaign_id
      join public.organizations o on o.id = c.org_id
     where c.status in ('approved', 'active') and o.status <> 'paused' and a.status = 'accepted'
       and a.stage_expired_at is not null and a.stage_expired_at <= now() - interval '24 hours'
       and a.stage_due_at is not null and a.stage_due_at <= now()
       and not exists (select 1 from public.campaign_videos v where v.campaign_id = c.id and v.status = 'submitted')
     for update of c
  loop
    update public.campaigns set status = 'cancelled',
           closed_reason = case when r.partial
             then 'Plazo vencido sin entrega ni respuesta: colaboración cancelada automáticamente. Los vídeos aprobados se mantienen; lo que no se entregó vuelve al saldo libre.'
             else 'Plazo vencido sin entrega ni respuesta: colaboración cancelada automáticamente, sin coste.' end
     where id = r.campaign_id and status in ('approved', 'active');
    perform public.log_activity(null, 'collab.auto_cancelled', 'campaign', r.campaign_id::text,
                                jsonb_build_object('stage', r.collab_stage, 'from', r.c_status, 'partial', r.partial));
    action := 'cancel'; application_id := r.id; campaign_id := r.campaign_id; creator_id := r.creator_id; org_id := r.org_id; stage := r.collab_stage; due_at := r.stage_due_at;
    return next;
  end loop;
end $$;
revoke all on function public.collab_deadlines_tick() from public, anon, authenticated;
grant execute on function public.collab_deadlines_tick() to service_role;
