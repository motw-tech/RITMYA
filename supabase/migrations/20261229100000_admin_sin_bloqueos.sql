-- Admin sin bloqueos (21/12/2026): «desde admin debe existir libertad absoluta para aprobar, rechazar, reabrir,
-- cerrar… no se debe bloquear ningún flujo de forma permanente». Cada salida es solo de Ritmya (service_role),
-- pide un motivo y queda en Actividad. Las reglas de la organización y del creador no cambian.
--
--   1, 2, 8  admin_readmit_application  mete (o vuelve a meter) a un creador: dado de baja, rechazado, retirado o
--                                       pendiente, sin mirar fecha de fin, máximo de creadores, pausa ni su rango.
--   3, 7     admin_set_campaign_end     nueva fecha de fin (sin el tope de un mes) y, si estaba terminada o
--                                       cancelada, la reabre.
--   4        admin_reverse_video        anula una aprobación sin el límite de 48 h (mismo dinero que la organización).
--   5        admin_reopen_video         un vídeo rechazado o anulado vuelve a «en revisión».
--   6        approve_video              Ritmya aprueba aunque el creador ya tenga el máximo de vídeos.
--   9        admin_set_collab_stage     paso y plazo de una colaboración, sin el «una sola vez».
--   10       close_campaign             Ritmya cancela aunque haya vídeos en revisión (se rechazan al cancelar).
--
-- ritmya.admin_override (solo dentro de la transacción de estas funciones) salta el tope de un mes de la campaña y
-- el rango del creador al aceptarle.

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

create or replace function public.admin_override_on() returns boolean
language sql stable set search_path = public as $$
  select coalesce(current_setting('ritmya.admin_override', true), '') = 'on'
$$;
revoke all on function public.admin_override_on() from public, anon, authenticated;
grant execute on function public.admin_override_on() to service_role;

-- Tope de un mes y rango del creador: no para Ritmya.
select pg_temp.patch_fn('public.campaigns_one_month()'::regprocedure,
$o$      if new.end_date > v_max then$o$,
$n$      if new.end_date > v_max and not public.admin_override_on() then$n$);

select pg_temp.patch_fn('public.campaign_applications_band_on_accept()'::regprocedure,
$o$  if new.status <> 'accepted' then return new; end if;$o$,
$n$  if new.status <> 'accepted' or public.admin_override_on() then return new; end if;$n$);

-- 6. Más vídeos que el máximo por creador, si lo aprueba Ritmya.
select pg_temp.patch_fn('public.approve_video(uuid, uuid, text, text)'::regprocedure,
$o$if v_approved >= c.max_videos_per_creator then$o$,
$n$if v_approved >= c.max_videos_per_creator and p_by <> 'admin' then$n$);

-- 10. Ritmya cancela aunque haya vídeos en revisión: campaigns_on_status los rechaza al cancelar.
select pg_temp.patch_fn('public.close_campaign(uuid, uuid, text, text)'::regprocedure,
$o$  if v_pending > 0 then$o$,
$n$  if v_pending > 0 and p_by <> 'admin' then$n$);

-- ---------- 1, 2, 8. Meter a un creador ----------
create or replace function public.admin_readmit_application(p_application uuid, p_actor uuid, p_cents integer, p_reason text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare a public.campaign_applications; c public.campaigns; v_price integer; v_from text;
begin
  if char_length(coalesce(trim(p_reason), '')) < 3 then raise exception 'Escribe el motivo: queda en Actividad.' using hint = 'no_reason'; end if;
  select * into a from public.campaign_applications where id = p_application;
  if not found then raise exception 'Propuesta no encontrada.' using hint = 'not_found'; end if;
  perform 1 from public.organizations where id = (select org_id from public.campaigns where id = a.campaign_id) for update;
  select * into c from public.campaigns where id = a.campaign_id for update;
  select * into a from public.campaign_applications where id = p_application for update;
  if a.status = 'accepted' then raise exception 'Ya está dentro.' using hint = 'already_in'; end if;
  v_price := coalesce(p_cents, a.agreed_cents, a.counter_cents, a.proposed_cents);
  if v_price is null or v_price < 100 then raise exception 'Indica el precio por vídeo (1 € como mínimo).' using hint = 'bad_price'; end if;
  v_from := a.status;
  perform set_config('ritmya.admin_override', 'on', true);
  update public.campaign_applications
     set status = 'accepted', agreed_cents = v_price, counter_note = null, decided_by = p_actor, decided_at = now(),
         deadline_at = now() + make_interval(days => greatest(coalesce(c.delivery_days, 3), 1)), deadline_extended_at = null,
         stage_due_at = case when collab_stage is not null then now() + interval '24 hours' end,
         stage_warned_at = null, stage_expired_at = null, stage_extended = false
   where id = a.id;
  perform set_config('ritmya.admin_override', '', true);
  perform public.log_activity(p_actor, 'application.readmitted_by_admin', 'campaign', a.campaign_id::text,
                              jsonb_build_object('application', a.id, 'creator', a.creator_id, 'from', v_from, 'price_cents', v_price, 'reason', trim(p_reason)));
  return jsonb_build_object('creator_id', a.creator_id, 'campaign_id', a.campaign_id, 'price_cents', v_price, 'from', v_from,
                            'campaign_status', c.status);
end $$;
revoke all on function public.admin_readmit_application(uuid, uuid, integer, text) from public, anon, authenticated;
grant execute on function public.admin_readmit_application(uuid, uuid, integer, text) to service_role;

-- ---------- 3, 7. Fecha de fin y reabrir ----------
create or replace function public.admin_set_campaign_end(p_campaign uuid, p_actor uuid, p_end date, p_reason text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare c public.campaigns; v_today date := (now() at time zone 'Europe/Madrid')::date; v_status text;
begin
  if char_length(coalesce(trim(p_reason), '')) < 3 then raise exception 'Escribe el motivo: queda en Actividad.' using hint = 'no_reason'; end if;
  if p_end is null or p_end < v_today then raise exception 'La fecha de fin tiene que ser hoy o después.' using hint = 'bad_end'; end if;
  perform 1 from public.organizations where id = (select org_id from public.campaigns where id = p_campaign) for update;
  select * into c from public.campaigns where id = p_campaign for update;
  if not found then raise exception 'Campaña no encontrada.' using hint = 'not_found'; end if;
  if c.status not in ('approved', 'active', 'paused', 'finished', 'cancelled') then
    raise exception 'La campaña aún no está publicada: cambia la fecha en «Datos de la campaña».' using hint = 'not_published';
  end if;
  -- Terminada o cancelada: vuelve a estar en marcha (o aprobada si no queda nadie dentro).
  v_status := case when c.status in ('finished', 'cancelled')
                   then case when exists (select 1 from public.campaign_applications where campaign_id = c.id and status = 'accepted') then 'active' else 'approved' end
                   else c.status end;
  perform set_config('ritmya.admin_override', 'on', true);
  update public.campaigns
     set end_date = p_end, status = v_status,
         closed_reason = case when v_status <> c.status then null else closed_reason end
   where id = c.id;
  perform set_config('ritmya.admin_override', '', true);
  perform public.log_activity(p_actor, case when v_status <> c.status then 'campaign.reopened_by_admin' else 'campaign.end_changed_by_admin' end,
                              'campaign', c.id::text,
                              jsonb_build_object('from_status', c.status, 'to_status', v_status, 'from_end', c.end_date, 'to_end', p_end, 'reason', trim(p_reason)));
  return jsonb_build_object('campaign_id', c.id, 'from_status', c.status, 'status', v_status, 'end_date', p_end,
                            'prizes_settled', c.prizes_settled_at is not null);
end $$;
revoke all on function public.admin_set_campaign_end(uuid, uuid, date, text) from public, anon, authenticated;
grant execute on function public.admin_set_campaign_end(uuid, uuid, date, text) to service_role;

-- ---------- 4. Anular una aprobación sin límite de tiempo ----------
create or replace function public.admin_reverse_video(p_video uuid, p_actor uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r jsonb;
begin
  -- El mismo dinero que cuando anula la organización (org_reverse_video), sin la ventana de 48 h.
  r := public.org_reverse_video(p_video, p_actor, p_reason, 1000000);
  update public.campaign_videos set org_comment = replace(org_comment, 'Aprobación anulada por la organización', 'Aprobación anulada por Ritmya')
   where id = p_video;
  perform public.log_activity(p_actor, 'video.reversed_by_admin', 'campaign', (r ->> 'campaign_id'),
                              jsonb_build_object('video', p_video, 'reason', trim(p_reason)));
  return r;
end $$;
revoke all on function public.admin_reverse_video(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.admin_reverse_video(uuid, uuid, text) to service_role;

-- ---------- 5. Volver a revisar un vídeo rechazado o anulado ----------
create or replace function public.admin_reopen_video(p_video uuid, p_actor uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v public.campaign_videos; v_earning text;
begin
  if char_length(coalesce(trim(p_reason), '')) < 3 then raise exception 'Escribe el motivo: queda en Actividad.' using hint = 'no_reason'; end if;
  select * into v from public.campaign_videos where id = p_video;
  if not found then raise exception 'Vídeo no encontrado.' using hint = 'not_found'; end if;
  perform 1 from public.organizations where id = (select org_id from public.campaigns where id = v.campaign_id) for update;
  perform 1 from public.campaigns where id = v.campaign_id for update;
  select * into v from public.campaign_videos where id = p_video for update;
  if v.status not in ('rejected', 'cancelled') then
    raise exception 'Solo se vuelve a revisar un vídeo rechazado o anulado.' using hint = 'not_closed';
  end if;
  if v.earning_id is not null then
    select status into v_earning from public.earnings where id = v.earning_id;
    -- Se lo quedó el creador al anularlo: aprobarlo otra vez le pagaría dos veces.
    if coalesce(v_earning, 'cancelled') <> 'cancelled' then
      raise exception 'El creador se quedó con el pago de este vídeo al anularlo: volver a aprobarlo le pagaría dos veces. Si hay que compensarle, usa un ajuste.'
        using hint = 'kept_payment';
    end if;
  end if;
  update public.campaign_videos
     set status = 'submitted', earning_id = null, decided_by = null, decided_at = null, review_from = now(),
         org_comment = 'Vuelve a revisión (Ritmya): ' || trim(p_reason), publish_deadline_at = null
   where id = v.id;
  perform public.log_activity(p_actor, 'video.reopened_by_admin', 'campaign', v.campaign_id::text,
                              jsonb_build_object('video', v.id, 'from', v.status, 'reason', trim(p_reason)));
  return jsonb_build_object('video_id', v.id, 'campaign_id', v.campaign_id, 'creator_id', v.creator_id, 'from', v.status);
end $$;
revoke all on function public.admin_reopen_video(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.admin_reopen_video(uuid, uuid, text) to service_role;

-- ---------- 9. Colaboraciones: paso y plazo ----------
create or replace function public.admin_set_collab_stage(p_application uuid, p_actor uuid, p_stage text, p_due timestamptz, p_reason text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare a public.campaign_applications; v_type text;
begin
  if char_length(coalesce(trim(p_reason), '')) < 3 then raise exception 'Escribe el motivo: queda en Actividad.' using hint = 'no_reason'; end if;
  if p_stage not in ('script', 'draft', 'publish') then raise exception 'Paso no válido.' using hint = 'bad_stage'; end if;
  if p_due is null or p_due <= now() then raise exception 'El plazo tiene que ser posterior a ahora.' using hint = 'bad_due'; end if;
  select * into a from public.campaign_applications where id = p_application for update;
  if not found or a.status <> 'accepted' then raise exception 'Este creador no está dentro de la colaboración.' using hint = 'not_active'; end if;
  select collab_type into v_type from public.campaigns where id = a.campaign_id;
  if v_type is null then raise exception 'Esta campaña no es una colaboración.' using hint = 'not_collab'; end if;
  update public.campaign_applications
     set collab_stage = p_stage, stage_due_at = p_due, stage_warned_at = null, stage_expired_at = null, stage_extended = false
   where id = a.id;
  perform public.log_activity(p_actor, 'collab.stage_set_by_admin', 'campaign', a.campaign_id::text,
                              jsonb_build_object('application', a.id, 'from', a.collab_stage, 'to', p_stage, 'due', p_due, 'reason', trim(p_reason)));
  return jsonb_build_object('creator_id', a.creator_id, 'campaign_id', a.campaign_id, 'stage', p_stage, 'due', p_due);
end $$;
revoke all on function public.admin_set_collab_stage(uuid, uuid, text, timestamptz, text) from public, anon, authenticated;
grant execute on function public.admin_set_collab_stage(uuid, uuid, text, timestamptz, text) to service_role;
