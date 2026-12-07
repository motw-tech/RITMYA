-- Plazos automáticos (auditoría de Joan, 05/12/2026, A3 / AD1 / N5). Hasta ahora solo se avisaba: las contraofertas
-- sin respuesta seguían abiertas semanas y los creadores fuera de plazo seguían dentro, con su dinero reservado.
--
--  1. Contraoferta: el creador tiene `counter_hours` (24 h) para aceptarla o rechazarla; si no, sale (withdrawn).
--     El aviso de «te queda 1 h» lo manda la tarea horaria.
--  2. Entrega: vencido el plazo sin vídeo que cuente, el artista tiene `extend_window_hours` (24 h) para «Darle más
--     tiempo» (una sola vez, `extend_hours`). Si no lo hace, o si vence también el plazo nuevo, el creador sale
--     (remove_creator_from_campaign: libera su reserva).
--  3. Revisión: un vídeo enviado sin revisar en `review_hours` (72 h) se aprueba solo (lo hace la app, que manda los
--     avisos y lanza la comprobación de la publicación). 0 = sin aprobación automática.
--
-- Fuera: campañas pausadas, organizaciones pausadas, creadores sin aprobar (el plazo no corre, como en los avisos) y
-- campañas de macroinfluencers (su propuesta tiene otro flujo). Los avisos van a la cola cron_notice_queue en la
-- misma transacción, como los de las campañas terminadas.

-- «Darle más tiempo» una sola vez (N5): cuándo se dio.
alter table public.campaign_applications add column if not exists deadline_extended_at timestamptz;
comment on column public.campaign_applications.deadline_extended_at is 'Cuándo el artista le dio más tiempo (una sola vez, 05/12/2026). Si vence el plazo nuevo, sale sin otra ventana.';

alter table public.cron_notice_queue drop constraint if exists cron_notice_queue_kind_check;
alter table public.cron_notice_queue add constraint cron_notice_queue_kind_check
  check (kind in ('campaign_finished', 'video_released', 'counter_expired', 'deadline_removed'));

-- Horas de un parámetro de la clave `campaigns` (Admin → Parámetros), con su valor por defecto y sus límites.
create or replace function public.campaign_hours(p_key text, p_default int, p_min int, p_max int)
returns int language plpgsql stable security definer set search_path = public as $$
declare v int;
begin
  begin
    v := nullif(trim(public.campaign_setting(p_key, p_default::text)), '')::numeric::int;
  exception when others then
    v := null;
  end;
  return least(greatest(coalesce(v, p_default), p_min), p_max);
end $$;
revoke all on function public.campaign_hours(text, int, int, int) from public, anon, authenticated;
grant execute on function public.campaign_hours(text, int, int, int) to service_role;

create or replace function public.expire_deadlines_queued()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  r record;
  v_counter int := public.campaign_hours('counter_hours', 24, 1, 168);
  v_window int := public.campaign_hours('extend_window_hours', 24, 1, 168);
  v_countered int := 0;
  v_removed int := 0;
  v_res jsonb;
begin
  -- 1. Contraofertas sin respuesta.
  for r in
    select a.id, a.campaign_id, a.creator_id, a.counter_cents, c.name as campaign_name, c.org_id
    from public.campaign_applications a
    join public.campaigns c on c.id = a.campaign_id and c.status in ('approved', 'active') and c.kind is distinct from 'macro'
    join public.organizations o on o.id = c.org_id and o.status <> 'paused'
    where a.status = 'countered' and a.decided_at is not null and a.decided_at < now() - make_interval(hours => v_counter)
    order by a.decided_at, a.id
    for update of a skip locked
  loop
    update public.campaign_applications
       set status = 'withdrawn', counter_note = 'No respondió a la contraoferta en ' || v_counter || ' h.', decided_by = null, decided_at = now()
     where id = r.id and status = 'countered';
    if found then
      v_countered := v_countered + 1;
      insert into public.cron_notice_queue (kind, payload)
      values ('counter_expired', jsonb_build_object('application_id', r.id, 'campaign_id', r.campaign_id, 'creator_id', r.creator_id,
                                                    'campaign_name', r.campaign_name, 'org_id', r.org_id, 'hours', v_counter));
    end if;
  end loop;

  -- 2. Fuera de plazo sin vídeo que cuente: sin prórroga, pasada la ventana del artista; con prórroga, al vencer.
  for r in
    select a.id, a.campaign_id, a.creator_id, a.deadline_at, a.deadline_extended_at, c.name as campaign_name, c.org_id
    from public.campaign_applications a
    join public.campaigns c on c.id = a.campaign_id and c.status in ('approved', 'active') and c.kind is distinct from 'macro'
    join public.organizations o on o.id = c.org_id and o.status <> 'paused'
    join public.creators cr on cr.user_id = a.creator_id and cr.review_status = 'approved'
    where a.status = 'accepted' and a.deadline_at is not null
      and a.deadline_at < now() - case when a.deadline_extended_at is null then make_interval(hours => v_window) else interval '0' end
      and not exists (select 1 from public.campaign_videos v where v.application_id = a.id and v.status not in ('rejected', 'cancelled'))
    order by a.deadline_at, a.id
  loop
    begin
      v_res := public.remove_creator_from_campaign(r.id, null,
        case when r.deadline_extended_at is null then 'No entregó el vídeo en el plazo y no se le dio más tiempo.'
             else 'No entregó el vídeo en el tiempo extra que se le dio.' end);
      v_removed := v_removed + 1;
      insert into public.cron_notice_queue (kind, payload)
      values ('deadline_removed', jsonb_build_object('application_id', r.id, 'campaign_id', r.campaign_id, 'creator_id', r.creator_id,
                                                     'campaign_name', r.campaign_name, 'org_id', r.org_id, 'extended', r.deadline_extended_at is not null));
    exception when others then
      -- Uno que falla (p. ej. ya dado de baja a la vez) no para los demás; se reintenta en la siguiente pasada.
      raise warning 'expire_deadlines_queued: % (%)', r.id, sqlerrm;
    end;
  end loop;

  return jsonb_build_object('counters_expired', v_countered, 'deadline_removed', v_removed);
end $$;
revoke all on function public.expire_deadlines_queued() from public, anon, authenticated;
grant execute on function public.expire_deadlines_queued() to service_role;

-- Vídeos enviados sin revisar en `review_hours`: los aprueba la app (approve_video con p_by = 'auto'). Fuera las
-- campañas en las que revisa Ritmya (review_mode = 'ritmya'), que tienen su propia cola.
create or replace function public.review_due_videos(p_limit int default 200)
returns table (id uuid, campaign_id uuid, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select v.id, v.campaign_id, v.created_at
  from public.campaign_videos v
  join public.campaigns c on c.id = v.campaign_id and c.status in ('approved', 'active', 'finished') and c.kind is distinct from 'macro'
                          and coalesce(c.review_mode, 'org') <> 'ritmya'
  join public.organizations o on o.id = c.org_id and o.status <> 'paused'
  join public.campaign_applications a on a.id = v.application_id and a.status = 'accepted'
  where public.campaign_hours('review_hours', 72, 0, 720) > 0
    and v.status = 'submitted'
    and v.created_at < now() - make_interval(hours => public.campaign_hours('review_hours', 72, 0, 720))
  order by v.created_at, v.id
  limit greatest(coalesce(p_limit, 200), 1);
$$;
revoke all on function public.review_due_videos(int) from public, anon, authenticated;
grant execute on function public.review_due_videos(int) to service_role;

-- Contraofertas a punto de caducar (aviso de «te queda 1 h» al creador), con orden total para paginar.
create or replace function public.counters_expiring(p_within_hours int default 1)
returns table (id uuid, campaign_id uuid, creator_id uuid, expires_at timestamptz)
language sql stable security definer set search_path = public as $$
  select a.id, a.campaign_id, a.creator_id, a.decided_at + make_interval(hours => public.campaign_hours('counter_hours', 24, 1, 168))
  from public.campaign_applications a
  join public.campaigns c on c.id = a.campaign_id and c.status in ('approved', 'active') and c.kind is distinct from 'macro'
  join public.organizations o on o.id = c.org_id and o.status <> 'paused'
  where a.status = 'countered' and a.decided_at is not null
    and a.decided_at + make_interval(hours => public.campaign_hours('counter_hours', 24, 1, 168)) > now()
    and a.decided_at + make_interval(hours => public.campaign_hours('counter_hours', 24, 1, 168)) <= now() + make_interval(hours => greatest(coalesce(p_within_hours, 1), 1))
  order by a.decided_at, a.id;
$$;
revoke all on function public.counters_expiring(int) from public, anon, authenticated;
grant execute on function public.counters_expiring(int) to service_role;
