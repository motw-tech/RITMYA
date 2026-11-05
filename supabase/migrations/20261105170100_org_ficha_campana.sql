-- =====================================================================
-- Repaso de punta a punta · ficha de campaña de la organización.
--
--  1. set_earning_status: al cancelar el movimiento de un vídeo pagado (lo usa también org_reverse_video al anular
--     una aprobación pagada) y anularse el vídeo, su bonus en juego ('reserved' o 'pending') se anula en la misma
--     transacción con evaluate_video_bonus, la misma regla que la tarea diaria («Vídeo anulado: sin bonus.»): si ya
--     había cargo del bonus, su movimiento se cancela y el cargo vuelve a la organización; si solo estaba reservado,
--     la reserva ya no cuenta (campaign_committed solo suma los vídeos aprobados) y queda 'void'. Antes quedaba
--     'reserved'/'pending' hasta la siguiente pasada de la tarea.
--  2. close_campaign devuelve además `inside`: los creadores que estaban dentro (propuesta aceptada), para que el
--     correo de cancelación distinga a quien solo tenía una propuesta (como al terminar la campaña).
-- Idempotente (create or replace). Las funciones redefinidas son su última versión entera (set_earning_status:
-- 20261104090200_rpc_dinero; close_campaign: 20261105110200_ciclo_campanas) con solo el cambio indicado; SECURITY
-- DEFINER con search_path fijo y los mismos privilegios (solo service_role).
-- =====================================================================

-- ---------- 1. Cancelar un movimiento de vídeo anula también su bonus ----------
-- Igual que en la 20261104090200_rpc_dinero, más la anulación del bonus del vídeo anulado.
create or replace function public.set_earning_status(p_earning uuid, p_status text, p_actor uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare e public.earnings; r public.earnings; v_reversed bigint := 0; v_video_cancelled boolean := false; v_ref text := null; v_bonus jsonb := null;
begin
  if p_status not in ('pending', 'available', 'cancelled') then raise exception 'Estado no válido.'; end if;
  select * into e from public.earnings where id = p_earning;
  if not found then raise exception 'Movimiento no encontrado.' using hint = 'not_found'; end if;
  if e.video_id is not null then
    perform 1 from public.organizations where id = (select c.org_id from public.campaign_videos v join public.campaigns c on c.id = v.campaign_id where v.id = e.video_id) for update;
    perform 1 from public.campaigns where id = (select campaign_id from public.campaign_videos where id = e.video_id) for update;
    perform 1 from public.campaign_videos where id = e.video_id for update;
  end if;
  select * into e from public.earnings where id = p_earning for update;
  if e.status = 'paid' then raise exception 'Este movimiento ya está pagado. Para corregirlo crea un ajuste.' using hint = 'paid'; end if;
  if e.payout_id is not null then raise exception 'Este movimiento está reservado en un cobro: paga o rechaza el cobro antes.' using hint = 'in_payout'; end if;
  if e.status = 'cancelled' then raise exception 'Un movimiento cancelado no se reactiva: crea uno nuevo.' using hint = 'cancelled'; end if;
  if e.status = p_status then raise exception 'El movimiento ya está en ese estado.' using hint = 'same_status'; end if;
  if p_status = 'cancelled' and coalesce(trim(p_reason), '') = '' then
    raise exception 'Escribe el motivo de la cancelación: se lo enviamos al creador.' using hint = 'no_reason';
  end if;

  update public.earnings set status = p_status, available_at = case when p_status = 'available' then now() else null end where id = e.id;

  if p_status = 'cancelled' then
    v_reversed := public.reverse_earning_charges(e.id, p_actor, p_reason);
    if e.kind = 'video' and e.video_id is not null then
      update public.campaign_videos set status = 'cancelled', org_comment = 'Anulado por Viralizamos: ' || trim(p_reason)
        where id = e.video_id and status = 'approved';
      v_video_cancelled := found;
      -- Vídeo anulado: sin bonus. Misma regla que la tarea diaria (evaluate_video_bonus, paso 1), ya con los bloqueos
      -- tomados en el mismo orden (organización → campaña → vídeo). El bonus es otro movimiento ('bonus'), así que
      -- cancelarlo no vuelve a entrar aquí.
      if v_video_cancelled and exists (select 1 from public.campaign_videos where id = e.video_id and bonus_status in ('reserved', 'pending')) then
        v_bonus := public.evaluate_video_bonus(e.video_id, p_actor);
      end if;
    end if;
  end if;

  -- Referido derivado: sigue el estado del origen si aún no está en un cobro ni pagado.
  select * into r from public.earnings where source_earning_id = e.id and kind = 'referral' for update;
  if found then
    if r.payout_id is null and r.status in ('pending', 'available') and r.status <> p_status then
      update public.earnings set status = p_status, available_at = case when p_status = 'available' then now() else null end where id = r.id;
      v_ref := 'updated';
    elsif r.status <> p_status then
      v_ref := 'locked';
    end if;
  end if;

  perform public.log_activity(p_actor, 'earning.' || p_status, 'earning', e.id::text,
                              jsonb_build_object('creator_id', e.creator_id, 'from', e.status, 'reason', p_reason, 'charge_reversed_cents', v_reversed,
                                                 'video_cancelled', v_video_cancelled, 'referral', v_ref, 'bonus', v_bonus ->> 'result'));
  return jsonb_build_object('creator_id', e.creator_id, 'amount_cents', e.amount_cents, 'kind', e.kind, 'from', e.status,
                            'charge_reversed_cents', v_reversed, 'video_cancelled', v_video_cancelled, 'referral', v_ref,
                            'referral_creator_id', r.creator_id, 'bonus', v_bonus ->> 'result');
end $$;

-- ---------- 2. Cancelar la campaña: quién estaba dentro ----------
-- Igual que en la 20261105110200_ciclo_campanas, más `inside` en la respuesta.
create or replace function public.close_campaign(p_campaign uuid, p_actor uuid, p_by text, p_reason text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare c public.campaigns; v_pending int; v_creators uuid[]; v_inside uuid[];
begin
  if p_by not in ('org', 'admin') then raise exception 'Actor no válido.'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Escribe el motivo: se lo enviamos a los creadores.' using hint = 'no_reason'; end if;
  perform 1 from public.organizations where id = (select org_id from public.campaigns where id = p_campaign) for update;
  select * into c from public.campaigns where id = p_campaign for update;
  if not found or (p_by = 'org' and c.status = 'draft') then raise exception 'Campaña no encontrada.' using hint = 'not_found'; end if;
  if c.status in ('finished', 'cancelled') then raise exception 'La campaña ya está cerrada.' using hint = 'closed'; end if;
  select count(*) into v_pending from public.campaign_videos where campaign_id = c.id and status = 'submitted';
  if v_pending > 0 then
    raise exception 'Hay % vídeo(s) en revisión: apruébalos o recházalos antes de cancelar.', v_pending using hint = 'videos_pending';
  end if;
  select coalesce(array_agg(distinct creator_id), '{}') into v_creators from public.campaign_applications
    where campaign_id = c.id and status in ('requested', 'countered', 'accepted');
  -- Antes de cancelar: el trigger de la campaña cierra las propuestas y participaciones.
  select coalesce(array_agg(distinct creator_id), '{}') into v_inside from public.campaign_applications
    where campaign_id = c.id and status = 'accepted';
  update public.campaigns set status = 'cancelled', closed_reason = trim(p_reason), org_decided_by = case when p_by = 'org' then p_actor else org_decided_by end,
         org_decided_at = case when p_by = 'org' then now() else org_decided_at end
    where id = c.id;
  perform public.log_activity(p_actor, 'campaign.cancelled_by_' || p_by, 'campaign', c.id::text,
                              jsonb_build_object('reason', p_reason, 'creators', to_jsonb(v_creators), 'from', c.status));
  return jsonb_build_object('creators', to_jsonb(v_creators), 'inside', to_jsonb(v_inside), 'from', c.status);
end $$;

-- ---------- Privilegios ----------
do $$
declare f regprocedure;
begin
  foreach f in array array[
    'public.set_earning_status(uuid, text, uuid, text)'::regprocedure,
    'public.close_campaign(uuid, uuid, text, text)'::regprocedure]
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
