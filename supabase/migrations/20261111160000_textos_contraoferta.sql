-- Textos del 11/11/2026: ante una contraoferta el creador ya no propone otro precio (la acepta o se retira).
-- Mismo cuerpo que accept_application en 20261107100000_tipo_modo_servicios.sql; solo cambia ese mensaje.
CREATE OR REPLACE FUNCTION public.accept_application(p_app uuid, p_actor uuid, p_by text, p_expected_cents integer DEFAULT NULL::integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  a public.campaign_applications; c public.campaigns; v_price int; v_count int; v_deadline timestamptz; v_activated boolean := false;
  v_free bigint; v_end timestamptz; v_capped boolean := false;
begin
  if p_by not in ('org', 'admin', 'creator') then raise exception 'Actor no válido.'; end if;
  select * into a from public.campaign_applications where id = p_app;
  if not found then raise exception 'Propuesta no encontrada.' using hint = 'not_found'; end if;
  -- Orden de bloqueo: campaña y después propuesta (igual en todas las funciones de propuestas).
  select * into c from public.campaigns where id = a.campaign_id for update;
  select * into a from public.campaign_applications where id = p_app for update;
  -- «Elegid los creadores por mí»: las propuestas las decide Ritmya, no la organización.
  if p_by = 'org' and c.selection_mode = 'ritmya' then
    raise exception 'En esta campaña Ritmya elige los creadores: las propuestas las decide Ritmya.' using hint = 'ritmya_selects';
  end if;
  if p_by = 'creator' then
    if a.creator_id <> p_actor then raise exception 'Propuesta no encontrada.' using hint = 'not_found'; end if;
    if a.status <> 'countered' or a.counter_cents is null then raise exception 'No hay contraoferta que aceptar.' using hint = 'no_counter'; end if;
    v_price := a.counter_cents;
  else
    if a.status = 'accepted' then raise exception 'Ya está dentro.' using hint = 'already_in'; end if;
    if a.status = 'countered' then
      raise exception 'Esperando la respuesta del creador a tu contraoferta: solo él puede aceptarla.' using hint = 'awaiting_creator';
    end if;
    if a.status <> 'requested' then
      raise exception 'Esta propuesta está cerrada (baja, retirada o rechazada). El creador tendría que volver a proponer.' using hint = 'closed';
    end if;
    v_price := a.proposed_cents;
  end if;
  if p_expected_cents is not null and v_price is distinct from p_expected_cents then
    raise exception 'La propuesta ha cambiado (ahora son %). Recarga la página.', public.fmt_eur(v_price) using hint = 'changed';
  end if;
  if v_price is null or v_price <= 0 then raise exception 'No hay precio que aceptar.' using hint = 'no_price'; end if;
  if c.status not in ('approved', 'active') then raise exception 'La campaña no admite creadores ahora mismo.' using hint = 'campaign_closed'; end if;
  if c.max_creators is not null then
    select count(*) into v_count from public.campaign_applications where campaign_id = c.id and status = 'accepted';
    if v_count >= c.max_creators then
      raise exception 'La campaña ya tiene % creadores (el máximo).', c.max_creators using hint = 'max_creators';
    end if;
  end if;
  if c.end_date is not null and c.end_date < (now() at time zone 'Europe/Madrid')::date then
    raise exception 'La campaña terminó el %: ya no entran creadores.', to_char(c.end_date, 'DD/MM/YYYY') using hint = 'campaign_ended';
  end if;
  if exists (select 1 from public.organizations where id = c.org_id and status = 'paused') then
    if p_by = 'creator' then
      raise exception 'La organización de esta campaña está en pausa: de momento no se pueden aceptar contraofertas.' using hint = 'org_paused';
    end if;
    raise exception 'La organización está en pausa: ahora mismo no se pueden aceptar creadores. Habla con Viralizamos.' using hint = 'org_paused';
  end if;
  if c.budget_cents is not null then
    v_free := public.campaign_free_cents(c.id);
    if v_free < v_price then
      if p_by = 'creator' then
        raise exception 'En la bolsa de esta campaña ya no cabe un vídeo a %. Escríbenos desde Ayuda o retírate de la campaña.', public.fmt_eur(v_price) using hint = 'sin_bolsa';
      end if;
      raise exception 'No cabe en la bolsa libre: quedan % y pide % por vídeo. Amplía la bolsa o haz una contraoferta más baja.',
        public.fmt_eur(greatest(v_free, 0)), public.fmt_eur(v_price) using hint = 'sin_bolsa';
    end if;
  end if;
  if p_by = 'creator' then
    perform public.assert_creator_active(a.creator_id);
  elsif not exists (select 1 from public.creators cr join public.profiles p on p.id = cr.user_id
                     where cr.user_id = a.creator_id and cr.review_status = 'approved' and p.status <> 'suspended') then
    raise exception 'Este creador no puede entrar ahora: su perfil está suspendido o pendiente de revisión.' using hint = 'creator_inactive';
  end if;
  if not public.creator_has_linked(a.creator_id, a.platform) then
    if p_by = 'creator' then
      raise exception 'Primero vincula tu cuenta de % en Cuentas vinculadas.', public.platform_label(a.platform) using hint = 'not_linked';
    end if;
    raise exception 'Este creador ya no tiene vinculada su cuenta de %: no se puede aceptar hasta que la vuelva a vincular.', public.platform_label(a.platform)
      using hint = 'not_linked';
  end if;
  v_deadline := now() + make_interval(days => c.delivery_days);
  if c.end_date is not null then
    v_end := ((c.end_date + 1)::timestamp at time zone 'Europe/Madrid');
    if v_end < v_deadline then
      v_deadline := v_end;
      v_capped := true;
    end if;
  end if;
  update public.campaign_applications
    set status = 'accepted', agreed_cents = v_price, decided_by = p_actor, decided_at = now(), deadline_at = v_deadline
    where id = a.id;
  if c.status = 'approved' then
    update public.campaigns set status = 'active' where id = c.id;
    v_activated := true;
  end if;
  perform public.log_activity(p_actor, case when p_by = 'creator' then 'application.counter_accepted' else 'application.accepted_by_' || p_by end,
                              'campaign', c.id::text, jsonb_build_object('application', a.id, 'price', v_price, 'deadline_capped', v_capped));
  return jsonb_build_object('price_cents', v_price, 'deadline_at', v_deadline, 'deadline_capped', v_capped, 'campaign_activated', v_activated,
                            'creator_id', a.creator_id, 'campaign_id', c.id, 'org_id', c.org_id, 'delivery_days', c.delivery_days);
end $function$

;
