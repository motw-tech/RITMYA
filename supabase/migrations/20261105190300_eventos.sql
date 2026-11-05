-- =====================================================================
-- Eventos y conciertos.
--
-- Una organización ofrece a los creadores una experiencia sin pago: ir a una grabación, a un concierto… El creador
-- no cobra nada; gana la experiencia o la entrada. Mismo recorrido que las campañas propuestas por la organización:
-- borrador → en revisión (Viralizamos) → publicado → cerrado o cancelado.
--
--  1. Tablas events y event_applications (solicitudes de los creadores: pendiente, aceptada, rechazada o cancelada
--     por el creador). Límites de los campos en CHECK, los mismos que el formulario (src/lib/events.ts).
--  2. RLS: la organización ve sus eventos y las solicitudes que reciben; el creador aprobado y activo ve los eventos
--     publicados y, además, los cerrados o cancelados en los que se apuntó, y solo sus solicitudes; el admin todo.
--     Sin escrituras directas: todo pasa por acciones de servidor (clave de servicio) y por estas RPC.
--  3. RPC (solo service_role), con el evento bloqueado (for update) para que dos decisiones a la vez no vendan más
--     plazas de las que hay: event_apply, event_decide, event_withdraw, event_cancel y event_close.
-- Idempotente (create … if not exists / create or replace). Funciones SECURITY DEFINER con search_path fijo.
-- =====================================================================

-- ---------- 1. Tablas ----------
create table if not exists public.events (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  title text not null check (char_length(title) between 2 and 120),
  description text not null default '' check (char_length(description) <= 5000),
  kind text not null default 'other' check (kind in ('recording', 'concert', 'other')),
  city text not null check (char_length(city) between 2 and 80),
  venue text not null check (char_length(venue) between 2 and 160),
  starts_at timestamptz not null,
  apply_by timestamptz not null,
  spots int not null check (spots between 1 and 1000),
  requirements text check (requirements is null or char_length(requirements) <= 3000),
  image_url text check (image_url is null or (char_length(image_url) <= 400 and image_url ~* '^https?://')),
  status text not null default 'draft' check (status in ('draft', 'pending_review', 'published', 'closed', 'cancelled')),
  review_note text check (review_note is null or char_length(review_note) <= 1000),
  cancel_reason text check (cancel_reason is null or char_length(cancel_reason) <= 500),
  created_by uuid references auth.users (id) on delete set null,
  submitted_at timestamptz,
  published_at timestamptz,
  published_by uuid references auth.users (id) on delete set null,
  closed_at timestamptz,
  closed_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint events_apply_by_before_start check (apply_by <= starts_at)
);
create index if not exists events_org_idx on public.events (org_id, created_at desc);
create index if not exists events_status_idx on public.events (status, starts_at);

create table if not exists public.event_applications (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  creator_id uuid not null references public.creators (user_id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'rejected', 'withdrawn')),
  message text check (message is null or char_length(message) <= 500),
  decided_by uuid references auth.users (id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint event_applications_one_per_creator unique (event_id, creator_id)
);
create index if not exists event_applications_creator_idx on public.event_applications (creator_id, created_at desc);
create index if not exists event_applications_event_idx on public.event_applications (event_id, status);

drop trigger if exists events_updated_at on public.events;
create trigger events_updated_at before update on public.events for each row execute function public.set_updated_at();
drop trigger if exists event_applications_updated_at on public.event_applications;
create trigger event_applications_updated_at before update on public.event_applications for each row execute function public.set_updated_at();

-- ---------- 2. RLS ----------
-- Ayudantes en `private` (SECURITY DEFINER): las políticas de events y event_applications se miran entre sí y, sin
-- ellos, Postgres detectaría recursión.
create or replace function private.my_event_ids()
returns setof uuid language sql stable security definer set search_path = '' as $$
  select e.id from public.events e
  where e.org_id in (select m.org_id from public.organization_members m join public.profiles p on p.id = m.user_id
                     where m.user_id = (select auth.uid()) and m.status = 'active' and p.status = 'active');
$$;
create or replace function private.my_event_applications()
returns setof uuid language sql stable security definer set search_path = '' as $$
  select a.event_id from public.event_applications a where a.creator_id = (select auth.uid());
$$;
-- Creador aprobado y con la cuenta activa (los que pueden ver y apuntarse a eventos).
create or replace function private.is_event_creator()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.creators cr join public.profiles p on p.id = cr.user_id
                 where cr.user_id = (select auth.uid()) and cr.review_status = 'approved' and p.status = 'active');
$$;
revoke execute on function private.my_event_ids() from public, anon;
revoke execute on function private.my_event_applications() from public, anon;
revoke execute on function private.is_event_creator() from public, anon;
grant execute on function private.my_event_ids() to authenticated, service_role;
grant execute on function private.my_event_applications() to authenticated, service_role;
grant execute on function private.is_event_creator() to authenticated, service_role;

alter table public.events enable row level security;
alter table public.event_applications enable row level security;

drop policy if exists "events: read" on public.events;
create policy "events: read" on public.events for select to authenticated
  using (org_id in (select public.my_org_ids())
         or (select public.is_admin())
         or ((select private.is_event_creator())
             and (status = 'published'
                  or (status in ('closed', 'cancelled') and id in (select private.my_event_applications())))));

drop policy if exists "event applications: read" on public.event_applications;
create policy "event applications: read" on public.event_applications for select to authenticated
  using (creator_id = (select auth.uid())
         or event_id in (select private.my_event_ids())
         or (select public.is_admin()));

grant select on public.events, public.event_applications to authenticated;
grant all on public.events, public.event_applications to service_role;

-- ---------- 3. RPC ----------

-- El creador se apunta (o vuelve a apuntarse tras cancelar su solicitud). Evento publicado, antes de la fecha límite,
-- con plazas libres y organización activa; creador aprobado y activo.
create or replace function public.event_apply(p_creator uuid, p_event uuid, p_message text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare e public.events; a public.event_applications; v_id uuid; v_taken int; v_again boolean := false; v_msg text := nullif(trim(p_message), '');
begin
  if v_msg is not null and char_length(v_msg) > 500 then
    raise exception 'El mensaje admite 500 caracteres.' using hint = 'bad_message';
  end if;
  perform public.assert_creator_active(p_creator);
  select * into e from public.events where id = p_event for update;
  if not found or e.status <> 'published' then
    raise exception 'Este evento no admite solicitudes ahora mismo.' using hint = 'event_closed';
  end if;
  if e.apply_by <= now() or e.starts_at <= now() then
    raise exception 'Ya ha pasado la fecha límite para apuntarse a este evento.' using hint = 'deadline';
  end if;
  if exists (select 1 from public.organizations where id = e.org_id and status <> 'active') then
    raise exception 'Este evento no admite solicitudes ahora mismo.' using hint = 'org_paused';
  end if;
  select * into a from public.event_applications where event_id = p_event and creator_id = p_creator for update;
  if found then
    if a.status in ('pending', 'accepted') then raise exception 'Ya te has apuntado a este evento.' using hint = 'already'; end if;
    if a.status = 'rejected' then raise exception 'La organización ya respondió a tu solicitud para este evento.' using hint = 'rejected'; end if;
  end if;
  select count(*) into v_taken from public.event_applications where event_id = p_event and status = 'accepted';
  if v_taken >= e.spots then
    raise exception 'Ya no quedan plazas en este evento.' using hint = 'full';
  end if;
  if a.id is not null then
    v_again := true;
    update public.event_applications
      set status = 'pending', message = v_msg, decided_by = null, decided_at = null, created_at = now()
      where id = a.id returning id into v_id;
  else
    insert into public.event_applications (event_id, creator_id, status, message)
    values (p_event, p_creator, 'pending', v_msg) returning id into v_id;
  end if;
  perform public.log_activity(p_creator, 'event.applied', 'event', p_event::text, jsonb_build_object('again', v_again));
  return jsonb_build_object('application_id', v_id, 'org_id', e.org_id, 'title', e.title, 'again', v_again);
end $$;

-- La organización (o Viralizamos) acepta o rechaza una solicitud pendiente. Con el evento bloqueado: dos
-- aceptaciones a la vez no pasan de las plazas.
create or replace function public.event_decide(p_app uuid, p_actor uuid, p_accept boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare a public.event_applications; e public.events; v_taken int;
begin
  select * into a from public.event_applications where id = p_app;
  if not found then raise exception 'Solicitud no encontrada.' using hint = 'not_found'; end if;
  -- Orden de bloqueo: evento y después solicitud (igual en todas las funciones de eventos).
  select * into e from public.events where id = a.event_id for update;
  select * into a from public.event_applications where id = p_app for update;
  if a.status <> 'pending' then raise exception 'Esta solicitud ya está respondida. Recarga la página.' using hint = 'decided'; end if;
  if e.status <> 'published' then raise exception 'El evento no está publicado: ya no se pueden responder solicitudes.' using hint = 'event_closed'; end if;
  if e.starts_at <= now() then raise exception 'El evento ya ha empezado.' using hint = 'started'; end if;
  if p_accept then
    if exists (select 1 from public.organizations where id = e.org_id and status <> 'active') then
      raise exception 'La organización está en pausa: ahora mismo no se pueden aceptar solicitudes. Habla con Viralizamos.' using hint = 'org_paused';
    end if;
    select count(*) into v_taken from public.event_applications where event_id = e.id and status = 'accepted';
    if v_taken >= e.spots then
      raise exception 'Ya no quedan plazas: el evento tiene % y están todas ocupadas.', e.spots using hint = 'full';
    end if;
    if not exists (select 1 from public.creators cr join public.profiles p on p.id = cr.user_id
                   where cr.user_id = a.creator_id and cr.review_status = 'approved' and p.status = 'active') then
      raise exception 'Este creador no puede ir ahora: su perfil está suspendido o pendiente de revisión.' using hint = 'creator_inactive';
    end if;
  end if;
  update public.event_applications
    set status = case when p_accept then 'accepted' else 'rejected' end, decided_by = p_actor, decided_at = now()
    where id = a.id;
  perform public.log_activity(p_actor, case when p_accept then 'event.accepted' else 'event.rejected' end, 'event', e.id::text,
                              jsonb_build_object('application_id', a.id, 'creator_id', a.creator_id));
  return jsonb_build_object('creator_id', a.creator_id, 'event_id', e.id, 'org_id', e.org_id, 'title', e.title,
                            'starts_at', e.starts_at, 'city', e.city, 'venue', e.venue,
                            'spots_left', e.spots - v_taken - case when p_accept then 1 else 0 end);
end $$;

-- El creador cancela su solicitud (pendiente o aceptada) antes de que empiece el evento: la plaza queda libre.
create or replace function public.event_withdraw(p_creator uuid, p_event uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare e public.events; a public.event_applications;
begin
  select * into e from public.events where id = p_event for update;
  if not found then raise exception 'Evento no encontrado.' using hint = 'not_found'; end if;
  select * into a from public.event_applications where event_id = p_event and creator_id = p_creator for update;
  if not found or a.status not in ('pending', 'accepted') then
    raise exception 'No tienes una solicitud activa en este evento.' using hint = 'no_application';
  end if;
  if e.starts_at <= now() then raise exception 'El evento ya ha empezado: ya no se puede cancelar la solicitud.' using hint = 'started'; end if;
  update public.event_applications set status = 'withdrawn', decided_at = now(), decided_by = p_creator where id = a.id;
  perform public.log_activity(p_creator, 'event.withdrawn', 'event', e.id::text, jsonb_build_object('was_accepted', a.status = 'accepted'));
  return jsonb_build_object('was_accepted', a.status = 'accepted', 'org_id', e.org_id, 'title', e.title, 'event_status', e.status);
end $$;

-- Cancela el evento (organización o Viralizamos) con motivo. Las solicitudes pendientes se cierran (rechazadas) y se
-- devuelve a quién avisar: los aceptados y los que esperaban respuesta.
create or replace function public.event_cancel(p_event uuid, p_actor uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare e public.events; v_reason text := trim(coalesce(p_reason, '')); v_accepted uuid[]; v_pending uuid[];
begin
  if char_length(v_reason) < 5 or char_length(v_reason) > 500 then
    raise exception 'Escribe el motivo (entre 5 y 500 caracteres): lo verán los creadores.' using hint = 'bad_reason';
  end if;
  select * into e from public.events where id = p_event for update;
  if not found then raise exception 'Evento no encontrado.' using hint = 'not_found'; end if;
  if e.status in ('closed', 'cancelled') then raise exception 'El evento ya está cerrado.' using hint = 'closed'; end if;
  if e.status = 'published' and e.starts_at <= now() then
    raise exception 'El evento ya se ha celebrado: ciérralo en lugar de cancelarlo.' using hint = 'started';
  end if;
  select coalesce(array_agg(creator_id) filter (where status = 'accepted'), '{}'),
         coalesce(array_agg(creator_id) filter (where status = 'pending'), '{}')
    into v_accepted, v_pending
    from public.event_applications where event_id = e.id;
  update public.event_applications set status = 'rejected', decided_by = p_actor, decided_at = now()
    where event_id = e.id and status = 'pending';
  update public.events set status = 'cancelled', cancel_reason = v_reason, closed_at = now(), closed_by = p_actor where id = e.id;
  perform public.log_activity(p_actor, 'event.cancelled', 'event', e.id::text,
                              jsonb_build_object('reason', v_reason, 'from', e.status, 'accepted', cardinality(v_accepted)));
  return jsonb_build_object('org_id', e.org_id, 'title', e.title, 'starts_at', e.starts_at, 'from', e.status,
                            'accepted', to_jsonb(v_accepted), 'pending', to_jsonb(v_pending));
end $$;

-- Cierra un evento publicado (ya celebrado o sin más solicitudes): las pendientes se cierran (rechazadas). Los
-- aceptados siguen aceptados.
create or replace function public.event_close(p_event uuid, p_actor uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare e public.events; v_pending uuid[];
begin
  select * into e from public.events where id = p_event for update;
  if not found then raise exception 'Evento no encontrado.' using hint = 'not_found'; end if;
  if e.status <> 'published' then raise exception 'Solo se cierra un evento publicado.' using hint = 'not_published'; end if;
  select coalesce(array_agg(creator_id), '{}') into v_pending from public.event_applications where event_id = e.id and status = 'pending';
  update public.event_applications set status = 'rejected', decided_by = p_actor, decided_at = now()
    where event_id = e.id and status = 'pending';
  update public.events set status = 'closed', closed_at = now(), closed_by = p_actor where id = e.id;
  perform public.log_activity(p_actor, 'event.closed', 'event', e.id::text, jsonb_build_object('pending', cardinality(v_pending)));
  return jsonb_build_object('org_id', e.org_id, 'title', e.title, 'pending', to_jsonb(v_pending));
end $$;

revoke execute on function public.event_apply(uuid, uuid, text) from public, anon, authenticated;
revoke execute on function public.event_decide(uuid, uuid, boolean) from public, anon, authenticated;
revoke execute on function public.event_withdraw(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.event_cancel(uuid, uuid, text) from public, anon, authenticated;
revoke execute on function public.event_close(uuid, uuid) from public, anon, authenticated;
grant execute on function public.event_apply(uuid, uuid, text) to service_role;
grant execute on function public.event_decide(uuid, uuid, boolean) to service_role;
grant execute on function public.event_withdraw(uuid, uuid) to service_role;
grant execute on function public.event_cancel(uuid, uuid, text) to service_role;
grant execute on function public.event_close(uuid, uuid) to service_role;
