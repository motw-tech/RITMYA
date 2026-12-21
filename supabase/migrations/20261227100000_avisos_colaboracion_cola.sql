-- Auditoría del 21/12/2026.
--
-- B5 / LOG-05: los avisos de plazos de las colaboraciones (aviso 4 h antes, plazo vencido y cancelación automática)
-- se marcaban en la base de datos una sola vez y se enviaban después: si fallaba el correo, el aviso se perdía.
-- Ahora collab_deadlines_tick_queued guarda cada aviso en cron_notice_queue en la misma transacción que la marca, y la
-- cola los envía con reintentos (drainCronNotices), como los avisos de campañas terminadas o plazos vencidos.
--
-- B11: la imagen de un evento solo puede ser un enlace https. NOT VALID: no se revisan las filas que ya existen.

alter table public.cron_notice_queue drop constraint if exists cron_notice_queue_kind_check;
alter table public.cron_notice_queue add constraint cron_notice_queue_kind_check
  check (kind in ('campaign_finished', 'video_released', 'counter_expired', 'deadline_removed', 'collab_deadline'));

create or replace function public.collab_deadlines_tick_queued()
returns jsonb language plpgsql security definer set search_path = public as $$
declare r record; v_warned int := 0; v_expired int := 0; v_cancelled int := 0;
begin
  for r in select * from public.collab_deadlines_tick() loop
    insert into public.cron_notice_queue (kind, payload) values ('collab_deadline', jsonb_build_object(
      'action', r.action, 'application_id', r.application_id, 'campaign_id', r.campaign_id, 'creator_id', r.creator_id,
      'org_id', r.org_id, 'stage', r.stage, 'due_at', r.due_at));
    if r.action = 'warn' then v_warned := v_warned + 1;
    elsif r.action = 'expire' then v_expired := v_expired + 1;
    elsif r.action = 'cancel' then v_cancelled := v_cancelled + 1;
    end if;
  end loop;
  return jsonb_build_object('warned', v_warned, 'expired', v_expired, 'cancelled', v_cancelled);
end $$;
revoke all on function public.collab_deadlines_tick_queued() from public, anon, authenticated;
grant execute on function public.collab_deadlines_tick_queued() to service_role;

alter table public.events drop constraint if exists events_image_url_https;
alter table public.events add constraint events_image_url_https check (image_url is null or image_url ~* '^https://') not valid;
