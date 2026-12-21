-- B3 de la auditoría (21/12/2026): en un evento cancelado ya no se puede «cancelar plaza». Antes se podía, y la
-- organización recibía un aviso falso de «queda una plaza libre». El resto de la función queda igual.
create or replace function public.event_withdraw(p_creator uuid, p_event uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare e public.events; a public.event_applications;
begin
  select * into e from public.events where id = p_event for update;
  if not found then raise exception 'Evento no encontrado.' using hint = 'not_found'; end if;
  if e.status = 'cancelled' then raise exception 'El evento está cancelado: no hace falta cancelar la plaza.' using hint = 'cancelled'; end if;
  select * into a from public.event_applications where event_id = p_event and creator_id = p_creator for update;
  if not found or a.status not in ('pending', 'accepted') then
    raise exception 'No tienes una solicitud activa en este evento.' using hint = 'no_application';
  end if;
  if e.starts_at <= now() then raise exception 'El evento ya ha empezado: ya no se puede cancelar la solicitud.' using hint = 'started'; end if;
  update public.event_applications set status = 'withdrawn', decided_at = now(), decided_by = p_creator where id = a.id;
  perform public.log_activity(p_creator, 'event.withdrawn', 'event', e.id::text, jsonb_build_object('was_accepted', a.status = 'accepted'));
  return jsonb_build_object('was_accepted', a.status = 'accepted', 'org_id', e.org_id, 'title', e.title, 'event_status', e.status);
end $$;

revoke execute on function public.event_withdraw(uuid, uuid) from public, anon, authenticated;
grant execute on function public.event_withdraw(uuid, uuid) to service_role;
