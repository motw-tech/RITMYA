-- Cierre diario de campañas tolerante a fallos (auditoría 01/12/2026).
--
-- finish_due_campaigns() solo capturaba raise_exception: cualquier otro error al terminar una campaña (un trigger,
-- un bloqueo, un dato inesperado) abortaba la función entera y ninguna de las demás campañas vencidas se terminaba.
-- Ahora cada campaña va en su propio bloque: si falla, se deshace solo esa, se registra en activity_log
-- («campaign.finish_failed», con el código y el mensaje del error) y se sigue con la siguiente. Al día siguiente se
-- vuelve a intentar, porque sigue vencida y sin terminar.
--
-- La firma y lo que devuelve no cambian (array con las campañas terminadas), así que finish_due_campaigns_queued y
-- el código no se tocan.

create or replace function public.finish_due_campaigns()
returns jsonb language plpgsql security definer set search_path = public as $$
declare r record; v_out jsonb := '[]'::jsonb;
begin
  for r in
    select id from public.campaigns
    where status in ('approved', 'active', 'paused') and end_date is not null and end_date < (now() at time zone 'Europe/Madrid')::date
    order by end_date, id
  loop
    begin
      v_out := v_out || jsonb_build_array(public.finish_campaign(r.id, null, 'system'));
    exception
      when raise_exception then
        -- Cambió de estado entre la lista y el bloqueo (alguien la canceló o la terminó): nada que hacer.
        null;
      when others then
        -- Fallo inesperado con esta campaña: se deshace solo ella, queda registrado y se sigue con las demás.
        raise warning 'finish_due_campaigns: no se pudo terminar la campaña % (%: %)', r.id, sqlstate, sqlerrm;
        perform public.log_activity(null, 'campaign.finish_failed', 'campaign', r.id::text,
                                    jsonb_build_object('sqlstate', sqlstate, 'error', left(sqlerrm, 500)));
    end;
  end loop;
  return v_out;
end $$;

-- Solo service_role (política de la 20261104190000), como antes.
revoke execute on function public.finish_due_campaigns() from public, anon, authenticated;
grant execute on function public.finish_due_campaigns() to service_role;
