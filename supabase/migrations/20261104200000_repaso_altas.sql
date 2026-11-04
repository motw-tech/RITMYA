-- =====================================================================
-- Repaso final de la auditoría 2026-11 (issues de prioridad alta y crítica sobre la rama auditoria/correcciones).
--
--  1. Cobros, remesas SEPA y Adyen (#294, #295, #300, #299):
--     · un cobro en una remesa abierta o confirmada, o con una transferencia de Adyen iniciada, no se puede
--       rechazar, devolver a «pedido» ni pagar por otra vía (set_payout_status); solo lo paga la propia remesa al
--       confirmarse o, si es de Adyen, el admin cuando Adyen confirma la transferencia;
--     · create_payout_batch no admite cobros con transferencia de Adyen y confirm_payout_batch falla (explicando
--       cuáles) si algún cobro de la remesa ya no está en «factura recibida»;
--     · «Pagar con Adyen» reclama el cobro de forma atómica antes de llamar a Adyen (claim_payout_transfer) y
--       guarda la referencia definitiva con finish_payout_transfer; release_payout_transfer deja el cobro libre si
--       Adyen confirma que la transferencia no se hizo o se devolvió;
--     · money_approvals admite la confirmación de remesas y los pagos con Adyen (doble aprobación).
--  2. Anular una aprobación (#296, #304): no si el creador ya ha publicado (enlace pegado); un borrador aprobado
--     y aún sin pagar (pay_on = 'publication') se anula sin mover dinero y libera su reserva de bonus.
--  3. Saldo libre (#305): descuenta lo comprometido (reservas de bonus y aprobados sin pagar) de TODAS las campañas
--     de la organización, sea cual sea su estado. Al cancelar una campaña las reservas se mantienen (el creador ya
--     tenía el vídeo aprobado) y siguen bloqueando saldo.
--  4. Bonus (#297, #305): evaluate_video_bonus devuelve 'reached' solo en la ejecución en la que se alcanza el
--     objetivo (un solo correo) y, si la organización no tiene saldo, no lanza error: deja el bonus en espera con
--     una nota y devuelve 'no_balance' (con first = true la primera vez, para avisar una sola vez).
--  5. Verificación de publicaciones (#298): publication_check_after = no volver a intentar antes de esa fecha (los
--     enlaces en revisión manual no bloquean a los nuevos). Se reinicia al pegar otro enlace.
-- Idempotente (if not exists / create or replace). Las funciones nuevas quedan solo para service_role (política
-- de privilegios de la 20261104190000).
-- =====================================================================

-- ---------- 1. Cobros, remesas y Adyen ----------
alter table public.payouts add column if not exists transfer_claimed_at timestamptz;
comment on column public.payouts.transfer_claimed_at is 'Momento en que se reclamó el cobro para iniciar la transferencia con Adyen (transfer_provider_ref = pending:… mientras tanto).';

alter table public.money_approvals drop constraint if exists money_approvals_kind_check;
alter table public.money_approvals add constraint money_approvals_kind_check
  check (kind in ('payout_paid', 'earning', 'org_transaction', 'payout_batch_confirm', 'payout_adyen'));

-- Máquina de estados de cobros (#11) + bloqueos de remesa y transferencia (#295):
--  · en una remesa generada (enviada al banco) o confirmada: solo la pasa a pagado confirm_payout_batch;
--  · con una transferencia de Adyen en curso (pending:…): nada hasta que termine;
--  · con una transferencia de Adyen iniciada: solo se puede marcar como pagado (o liberar con release_payout_transfer).
create or replace function public.set_payout_status(p_payout uuid, p_status text, p_actor uuid, p_note text, p_without_invoice boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare p public.payouts; b public.payout_batches; v_rows int; v_ok boolean;
begin
  select * into p from public.payouts where id = p_payout for update;
  if not found then raise exception 'Cobro no encontrado.' using hint = 'not_found'; end if;
  if p.status = p_status then raise exception 'El cobro ya está en ese estado.' using hint = 'same_status'; end if;
  if p.status in ('paid', 'rejected') then
    raise exception 'Este cobro está %: es un estado final. Si hay que corregir algo, usa un ajuste.', case p.status when 'paid' then 'pagado' else 'rechazado' end using hint = 'final';
  end if;
  if p.batch_id is not null then
    select * into b from public.payout_batches where id = p.batch_id;
    if found and b.status in ('generated', 'confirmed')
       and not (p_status = 'paid' and coalesce(current_setting('viralizamos.confirming_batch', true), '') = b.id::text) then
      raise exception 'Este cobro está en la remesa SEPA % (enviada al banco): se marca como pagado al confirmar la remesa. Para cambiarlo, anula antes la remesa.', b.reference
        using hint = 'in_batch';
    end if;
  end if;
  if p.transfer_provider_ref like 'pending:%' then
    raise exception 'Se está iniciando una transferencia con Adyen para este cobro. Espera unos minutos y recarga.' using hint = 'transfer_pending';
  end if;
  if p.transfer_provider_ref is not null and p_status <> 'paid' then
    raise exception 'Este cobro tiene una transferencia de Adyen iniciada (%): solo se puede marcar como pagado. Si Adyen la ha rechazado o devuelto, márcalo antes como «transferencia fallida».', p.transfer_provider_ref
      using hint = 'in_transfer';
  end if;
  v_ok := case
    when p.status = 'requested' and p_status in ('invoice_received', 'rejected') then true
    when p.status = 'requested' and p_status = 'paid' then coalesce(p_without_invoice, false)
    when p.status = 'invoice_received' and p_status in ('paid', 'rejected', 'requested') then true
    else false end;
  if not v_ok then
    if p.status = 'requested' and p_status = 'paid' then
      raise exception 'Este cobro no tiene factura. Para pagarlo sin factura confírmalo explícitamente.' using hint = 'no_invoice';
    end if;
    raise exception 'Cambio de estado no permitido.' using hint = 'bad_transition';
  end if;

  if p_status = 'paid' then
    update public.earnings set status = 'paid' where payout_id = p.id and status = 'available';
    get diagnostics v_rows = row_count;
    if v_rows = 0 then raise exception 'Este cobro no tiene movimientos reservados: no se puede marcar como pagado.' using hint = 'no_earnings'; end if;
  elsif p_status = 'rejected' then
    -- Libera los movimientos para que pueda volver a pedir el cobro.
    update public.earnings set payout_id = null where payout_id = p.id and status = 'available';
  end if;

  update public.payouts
    set status = p_status,
        paid_at = case when p_status = 'paid' then now() else null end,
        paid_by = case when p_status = 'paid' then p_actor else null end,
        payment_reference = case when p_status = 'paid' and p.transfer_provider_ref is not null then coalesce(payment_reference, 'Adyen ' || p.transfer_provider_ref)
                                 else payment_reference end,
        admin_note = case when nullif(trim(p_note), '') is null then admin_note
                          else concat_ws(E'\n', admin_note, to_char(now() at time zone 'Europe/Madrid', 'DD/MM/YYYY') || ': ' || trim(p_note)) end
    where id = p.id;
  perform public.log_activity(p_actor, 'payout.' || p_status, 'payout', p.id::text,
                              jsonb_build_object('from', p.status, 'note', p_note, 'without_invoice', p.status = 'requested' and p_status = 'paid',
                                                 'amount_cents', p.amount_cents, 'net_cents', p.net_cents, 'batch_id', p.batch_id,
                                                 'transfer', p.transfer_provider_ref));
  return jsonb_build_object('creator_id', p.creator_id, 'amount_cents', p.amount_cents, 'fee_cents', p.fee_cents,
                            'net_cents', coalesce(p.net_cents, p.amount_cents), 'from', p.status, 'to', p_status);
end $$;

-- Remesa: solo cobros con factura recibida, fuera de cualquier remesa y sin transferencia de Adyen (#294).
create or replace function public.create_payout_batch(p_payouts uuid[], p_reference text, p_execution_date date, p_expected_total bigint,
                                                      p_xml text, p_debtor_iban text, p_actor uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_n int; v_total bigint; v_bad int; v_adyen int; v_id uuid;
begin
  if coalesce(array_length(p_payouts, 1), 0) = 0 then raise exception 'Elige al menos un cobro.' using hint = 'empty'; end if;
  if coalesce(trim(p_reference), '') = '' or coalesce(trim(p_xml), '') = '' then raise exception 'Faltan datos de la remesa.'; end if;
  if p_execution_date < current_date then raise exception 'La fecha de ejecución no puede ser pasada.' using hint = 'bad_date'; end if;
  perform 1 from public.payouts where id = any(p_payouts) order by id for update;
  select count(*), coalesce(sum(coalesce(net_cents, amount_cents)), 0),
         count(*) filter (where status <> 'invoice_received' or batch_id is not null),
         count(*) filter (where transfer_provider_ref is not null)
    into v_n, v_total, v_bad, v_adyen
  from public.payouts where id = any(p_payouts);
  if v_n <> array_length(p_payouts, 1) then raise exception 'Algún cobro no existe.' using hint = 'not_found'; end if;
  if v_adyen > 0 then
    raise exception '% cobro(s) ya tienen una transferencia de Adyen iniciada: no se pueden remesar.', v_adyen using hint = 'in_transfer';
  end if;
  if v_bad > 0 then raise exception 'Solo se pueden remesar cobros con factura recibida que no estén en otra remesa.' using hint = 'bad_status'; end if;
  if v_total <> p_expected_total then raise exception 'Los importes han cambiado mientras generabas la remesa. Vuelve a generarla.' using hint = 'race'; end if;
  insert into public.payout_batches (reference, execution_date, total_cents, payouts_count, debtor_iban, xml, created_by)
  values (trim(p_reference), p_execution_date, v_total, v_n, p_debtor_iban, p_xml, p_actor)
  returning id into v_id;
  update public.payouts set batch_id = v_id where id = any(p_payouts);
  perform public.log_activity(p_actor, 'payout_batch.created', 'payout_batch', v_id::text, jsonb_build_object('reference', p_reference, 'payouts', v_n, 'total_cents', v_total));
  return jsonb_build_object('batch_id', v_id, 'total_cents', v_total, 'payouts', v_n);
end $$;

-- Confirmar que el banco ha ejecutado la remesa: todos los cobros tienen que seguir en «factura recibida»
-- (si alguno cambió, falla y dice cuáles: el banco los ha pagado igual y hay que revisarlo a mano).
create or replace function public.confirm_payout_batch(p_batch uuid, p_actor uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare b public.payout_batches; p public.payouts; v_paid int := 0; v_creators jsonb := '[]'::jsonb; v_bad text;
begin
  select * into b from public.payout_batches where id = p_batch for update;
  if not found then raise exception 'Remesa no encontrada.' using hint = 'not_found'; end if;
  if b.status <> 'generated' then raise exception 'Esta remesa ya está %.', case b.status when 'confirmed' then 'confirmada' else 'anulada' end using hint = 'closed'; end if;
  perform 1 from public.payouts where batch_id = b.id order by id for update;
  select string_agg(coalesce(c.display_name, left(x.creator_id::text, 8)) || ' (' ||
                    case x.status when 'paid' then 'ya pagado' when 'rejected' then 'rechazado' when 'requested' then 'sin factura' else x.status end || ')', ', ')
    into v_bad
  from public.payouts x left join public.creators c on c.user_id = x.creator_id
  where x.batch_id = b.id and x.status <> 'invoice_received';
  if v_bad is not null then
    raise exception 'No se puede confirmar la remesa %: estos cobros ya no están pendientes de pago: %. El banco los ha pagado igualmente: revísalos antes de confirmar.', b.reference, v_bad
      using hint = 'altered';
  end if;
  -- set_payout_status solo deja pagar un cobro de una remesa abierta desde aquí.
  perform set_config('viralizamos.confirming_batch', b.id::text, true);
  for p in select * from public.payouts where batch_id = b.id order by requested_at loop
    perform public.set_payout_status(p.id, 'paid', p_actor, 'Remesa SEPA ' || b.reference, false);
    update public.payouts set payment_reference = b.reference where id = p.id;
    v_paid := v_paid + 1;
    v_creators := v_creators || jsonb_build_object('creator_id', p.creator_id, 'net_cents', coalesce(p.net_cents, p.amount_cents));
  end loop;
  perform set_config('viralizamos.confirming_batch', '', true);
  update public.payout_batches set status = 'confirmed', confirmed_at = now(), confirmed_by = p_actor where id = b.id;
  perform public.log_activity(p_actor, 'payout_batch.confirmed', 'payout_batch', b.id::text, jsonb_build_object('reference', b.reference, 'paid', v_paid));
  return jsonb_build_object('paid', v_paid, 'skipped', 0, 'reference', b.reference, 'creators', v_creators, 'total_cents', b.total_cents);
end $$;

-- «Pagar con Adyen» (#300): reclama el cobro antes de llamar a Adyen. Solo un reclamo a la vez; un reclamo que
-- lleva más de 10 minutos sin terminar (p. ej. se cortó la función) se puede repetir: la petición a Adyen usa el id
-- del cobro como clave de idempotencia, así que repetirla no crea otra transferencia.
create or replace function public.claim_payout_transfer(p_payout uuid, p_actor uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare p public.payouts; b public.payout_batches; v_claim text; v_retry boolean;
begin
  select * into p from public.payouts where id = p_payout for update;
  if not found then raise exception 'Cobro no encontrado.' using hint = 'not_found'; end if;
  if p.status <> 'invoice_received' then raise exception 'Solo se pagan cobros con la factura recibida.' using hint = 'bad_status'; end if;
  if p.batch_id is not null then
    select * into b from public.payout_batches where id = p.batch_id;
    raise exception 'Este cobro está en la remesa SEPA %: no se puede pagar también con Adyen.', coalesce(b.reference, '') using hint = 'in_batch';
  end if;
  v_retry := p.transfer_provider_ref like 'pending:%' and p.transfer_claimed_at < now() - interval '10 minutes';
  if p.transfer_provider_ref is not null and not v_retry then
    raise exception 'Este cobro ya tiene una transferencia iniciada.' using hint = 'already_started';
  end if;
  v_claim := 'pending:' || gen_random_uuid();
  update public.payouts set transfer_provider_ref = v_claim, transfer_claimed_at = now() where id = p.id;
  perform public.log_activity(p_actor, 'payout.adyen_claimed', 'payout', p.id::text, jsonb_build_object('retry', v_retry, 'net_cents', coalesce(p.net_cents, p.amount_cents)));
  return jsonb_build_object('claim', v_claim, 'retry', v_retry, 'creator_id', p.creator_id, 'net_cents', coalesce(p.net_cents, p.amount_cents));
end $$;

-- Resultado de la llamada a Adyen: p_ref = id de la transferencia, o null si Adyen la rechazó (se libera el cobro).
create or replace function public.finish_payout_transfer(p_payout uuid, p_claim text, p_ref text, p_actor uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare p public.payouts;
begin
  select * into p from public.payouts where id = p_payout for update;
  if not found then raise exception 'Cobro no encontrado.' using hint = 'not_found'; end if;
  if p.transfer_provider_ref is distinct from p_claim then
    raise exception 'El cobro ha cambiado mientras se iniciaba la transferencia: revísalo en Adyen antes de hacer nada más.' using hint = 'claim_lost';
  end if;
  update public.payouts
    set transfer_provider_ref = nullif(trim(p_ref), ''),
        transfer_claimed_at = case when nullif(trim(p_ref), '') is null then null else transfer_claimed_at end
    where id = p.id;
  perform public.log_activity(p_actor, case when nullif(trim(p_ref), '') is null then 'payout.adyen_released' else 'payout.adyen_transfer' end,
                              'payout', p.id::text, jsonb_build_object('transfer', p_ref));
  return jsonb_build_object('transfer', p_ref);
end $$;

-- Adyen confirma que la transferencia no se hizo o se devolvió: el cobro vuelve a estar libre (con nota).
create or replace function public.release_payout_transfer(p_payout uuid, p_actor uuid, p_note text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare p public.payouts;
begin
  if coalesce(trim(p_note), '') = '' then raise exception 'Escribe qué ha pasado con la transferencia.' using hint = 'no_reason'; end if;
  select * into p from public.payouts where id = p_payout for update;
  if not found then raise exception 'Cobro no encontrado.' using hint = 'not_found'; end if;
  if p.status <> 'invoice_received' or p.transfer_provider_ref is null then
    raise exception 'Este cobro no tiene una transferencia de Adyen abierta.' using hint = 'no_transfer';
  end if;
  if p.transfer_provider_ref like 'pending:%' then
    raise exception 'La transferencia se está iniciando: espera a que termine para saber si Adyen la ha creado.' using hint = 'transfer_pending';
  end if;
  update public.payouts
    set transfer_provider_ref = null, transfer_claimed_at = null,
        admin_note = concat_ws(E'\n', admin_note, to_char(now() at time zone 'Europe/Madrid', 'DD/MM/YYYY') || ': transferencia Adyen ' || p.transfer_provider_ref || ' fallida: ' || trim(p_note))
    where id = p.id;
  perform public.log_activity(p_actor, 'payout.adyen_failed', 'payout', p.id::text, jsonb_build_object('transfer', p.transfer_provider_ref, 'note', p_note));
  return jsonb_build_object('transfer', p.transfer_provider_ref, 'creator_id', p.creator_id);
end $$;

-- ---------- 2. Anular una aprobación (#296, #304) ----------
-- La organización puede anular en 48 h un vídeo aprobado si el creador no lo ha publicado todavía (no ha pegado el
-- enlace) y no ha pedido el cobro. Pagado al aprobar: se devuelve el cargo y se cancela el movimiento. Sin pagar
-- (pay_on = 'publication'): el vídeo pasa a rechazado sin mover dinero y se libera su reserva de bonus.
create or replace function public.org_reverse_video(p_video uuid, p_actor uuid, p_reason text, p_window_hours int default 48)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v public.campaign_videos; e public.earnings; r jsonb;
begin
  if coalesce(trim(p_reason), '') = '' then raise exception 'Escribe el motivo: se lo enviamos al creador.' using hint = 'no_reason'; end if;
  select * into v from public.campaign_videos where id = p_video;
  if not found then raise exception 'Vídeo no encontrado.' using hint = 'not_found'; end if;
  -- Orden de bloqueo: organización → campaña → vídeo.
  perform 1 from public.organizations where id = (select org_id from public.campaigns where id = v.campaign_id) for update;
  perform 1 from public.campaigns where id = v.campaign_id for update;
  select * into v from public.campaign_videos where id = p_video for update;
  if v.status <> 'approved' then raise exception 'Solo se puede anular un vídeo aprobado.' using hint = 'not_approved'; end if;
  if v.published_url is not null or coalesce(v.publication_status, 'pending') in ('submitted', 'verified', 'removed') then
    raise exception 'El creador ya ha publicado este vídeo: la aprobación ya no se puede anular desde aquí. Si hay un problema, habla con Viralizamos.'
      using hint = 'published';
  end if;
  if v.decided_at is null or v.decided_at < now() - make_interval(hours => p_window_hours) then
    raise exception 'Han pasado más de % h desde la aprobación: pide la anulación a Viralizamos.', p_window_hours using hint = 'window_closed';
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

  select * into e from public.earnings where id = v.earning_id;
  if e.payout_id is not null or e.status not in ('pending', 'available') then
    raise exception 'El creador ya ha pedido el cobro de este dinero: habla con Viralizamos.' using hint = 'in_payout';
  end if;
  r := public.set_earning_status(v.earning_id, 'cancelled', p_actor, 'Anulado por la organización: ' || trim(p_reason));
  update public.campaign_videos set org_comment = 'Aprobación anulada por la organización: ' || trim(p_reason) where id = v.id;
  perform public.log_activity(p_actor, 'video.reversed_by_org', 'campaign', v.campaign_id::text,
                              jsonb_build_object('video', v.id, 'reason', p_reason, 'paid', true, 'result', r));
  return r || jsonb_build_object('creator_id', v.creator_id, 'campaign_id', v.campaign_id, 'paid', true);
end $$;

-- ---------- 3. Saldo libre (#305) ----------
-- Saldo libre = saldo − lo que aún pueden gastar las campañas abiertas con bolsa (bolsa − gastado, y nunca menos de
-- lo comprometido) − lo comprometido en el resto de campañas (sin bolsa, terminadas, canceladas…): reservas de bonus
-- y vídeos aprobados que se pagan al verificar la publicación.
create or replace function public.org_free_balance(p_org uuid)
returns bigint language plpgsql stable security definer set search_path = public as $$
begin
  if not (public.is_service() or public.is_admin() or public.is_org_member(p_org)) then
    raise exception 'Sin permiso.' using errcode = '42501';
  end if;
  return (select coalesce(sum(amount_cents), 0) from public.org_transactions where org_id = p_org)
       - (select coalesce(sum(
                   case when c.status in ('approved', 'active', 'paused') and c.budget_cents is not null
                        then greatest(c.budget_cents - public.campaign_spent(c.id), public.campaign_committed(c.id), 0)
                        else public.campaign_committed(c.id) end), 0)
            from public.campaigns c
           where c.org_id = p_org);
end $$;

-- ---------- 4. Bonus a 30 días (#297, #305) ----------
-- Igual que en la 20261104180000, con dos cambios:
--   · 'reached' solo en la ejecución en la que se alcanza el objetivo (las siguientes devuelven 'pending');
--   · sin saldo de la organización no lanza error: el bonus sigue reservado con una nota, devuelve 'no_balance'
--     (first = true la primera vez) y se reintenta al día siguiente (cuando entre saldo, se cobra).
create or replace function public.evaluate_video_bonus(p_video uuid, p_actor uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v public.campaign_videos;
  c public.campaigns;
  o public.organizations;
  e public.earnings;
  v_day int := greatest(1, coalesce(public.campaign_setting('bonus_day', '30')::int, 30));
  v_base timestamptz;
  v_balance bigint;
  v_name text;
  v_earning uuid;
  v_ref jsonb;
  v_measured_ok boolean;
  v_reached boolean := false;
  v_first boolean;
begin
  select * into v from public.campaign_videos where id = p_video;
  if not found then raise exception 'Vídeo no encontrado.' using hint = 'not_found'; end if;
  select * into o from public.organizations where id = (select org_id from public.campaigns where id = v.campaign_id) for update;
  select * into c from public.campaigns where id = v.campaign_id for update;
  select * into v from public.campaign_videos where id = p_video for update;
  if v.bonus_status is null or v.bonus_status not in ('reserved', 'pending') then
    return jsonb_build_object('result', 'skipped', 'bonus_status', v.bonus_status);
  end if;

  -- El movimiento del bonus lo pudo tocar el admin a mano: se respeta.
  if v.bonus_earning_id is not null then
    select * into e from public.earnings where id = v.bonus_earning_id;
    if e.status = 'cancelled' then
      update public.campaign_videos set bonus_status = 'void', bonus_evaluated_at = now(), bonus_note = 'Bonus anulado por Viralizamos.' where id = v.id;
      return jsonb_build_object('result', 'void');
    elsif e.status in ('available', 'paid') then
      update public.campaign_videos set bonus_status = 'granted', bonus_evaluated_at = now() where id = v.id;
      return jsonb_build_object('result', 'granted');
    end if;
  end if;

  -- 1. Vídeo anulado o retirado de la red antes del día bonus_day: sin bonus.
  if v.status <> 'approved' or v.publication_status = 'removed' then
    if v.bonus_earning_id is not null then
      perform public.set_earning_status(v.bonus_earning_id, 'cancelled', p_actor,
        case when v.status <> 'approved' then 'El vídeo se anuló' else format('El vídeo dejó de estar publicado antes del día %s', v_day) end);
    end if;
    update public.campaign_videos set bonus_status = 'void', bonus_evaluated_at = now(),
      bonus_note = case when v.status <> 'approved' then 'Vídeo anulado: sin bonus.' else format('El vídeo dejó de estar publicado antes del día %s: sin bonus.', v_day) end
      where id = v.id;
    return jsonb_build_object('result', 'void', 'creator_id', v.creator_id, 'campaign_id', v.campaign_id);
  end if;

  -- 2. Sin publicación verificada: espera; si pasa demasiado tiempo, se pierde.
  v_base := coalesce(v.published_at, v.verified_at);
  if v.publication_status <> 'verified' or v_base is null then
    if v.decided_at < now() - make_interval(days => v_day + 30) then
      update public.campaign_videos set bonus_status = 'missed', bonus_evaluated_at = now(), bonus_note = 'La publicación no se verificó a tiempo.' where id = v.id;
      return jsonb_build_object('result', 'missed', 'creator_id', v.creator_id, 'campaign_id', v.campaign_id);
    end if;
    return jsonb_build_object('result', 'waiting_publication');
  end if;

  -- 3. Objetivo alcanzado: bonus pendiente + cargo a la organización (la reserva pasa a gastado).
  if v.bonus_status = 'reserved' and coalesce(v.views, 0) >= v.bonus_target_views then
    select coalesce(sum(amount_cents), 0) into v_balance from public.org_transactions where org_id = o.id;
    if v_balance + o.credit_limit_cents - v.bonus_reserved_cents < 0 then
      -- Sin saldo: no se pierde ni se queda en error. Queda reservado con la nota y se reintenta a diario.
      v_first := coalesce(v.bonus_note, '') not like 'Objetivo alcanzado: pendiente de saldo%';
      update public.campaign_videos
        set bonus_evaluated_at = now(),
            bonus_note = case when v_first then format('Objetivo alcanzado: pendiente de saldo de la organización desde el %s.', to_char(now() at time zone 'Europe/Madrid', 'DD/MM/YYYY'))
                              else bonus_note end
        where id = v.id;
      if v_first then
        perform public.log_activity(p_actor, 'bonus.no_balance', 'campaign', c.id::text,
                                    jsonb_build_object('video', v.id, 'cents', v.bonus_reserved_cents, 'balance_cents', v_balance));
      end if;
      return jsonb_build_object('result', 'no_balance', 'first', v_first, 'creator_id', v.creator_id, 'campaign_id', v.campaign_id, 'org_id', o.id,
                                'cents', v.bonus_reserved_cents, 'balance_cents', v_balance);
    end if;
    select display_name into v_name from public.creators where user_id = v.creator_id;
    insert into public.earnings (creator_id, kind, amount_cents, campaign_name, campaign_id, sound, description, status, video_id, cost_bearer, created_by)
    values (v.creator_id, 'bonus', v.bonus_reserved_cents, c.name, c.id,
            case when c.song_title is not null then trim(coalesce(c.artist_name, '') || ' – ' || c.song_title) end,
            format('Bonus por views · %s views (objetivo %s)', v.views, v.bonus_target_views), 'pending', v.id, 'org', p_actor)
    returning id into v_earning;
    insert into public.org_transactions (org_id, kind, amount_cents, reason, campaign_id, earning_id, budget_used_cents, created_by)
    values (o.id, 'charge', -v.bonus_reserved_cents, 'Bonus por views de ' || coalesce(v_name, 'creador'), c.id, v_earning, v.bonus_reserved_cents, p_actor);
    v_ref := public.create_referral_commission(v_earning, p_actor);
    update public.campaign_videos set bonus_status = 'pending', bonus_earning_id = v_earning, bonus_evaluated_at = now(), bonus_note = null where id = v.id;
    perform public.log_activity(p_actor, 'bonus.reached', 'campaign', c.id::text,
                                jsonb_build_object('video', v.id, 'earning', v_earning, 'cents', v.bonus_reserved_cents, 'views', v.views, 'target', v.bonus_target_views, 'referral', v_ref));
    v_reached := true;
    select * into v from public.campaign_videos where id = p_video;
  end if;

  -- 4. Día bonus_day: hace falta una medición reciente que confirme que sigue publicado.
  if now() < v_base + make_interval(days => v_day) then
    return jsonb_build_object('result', case when v_reached then 'reached' when v.bonus_status = 'pending' then 'pending' else 'waiting' end,
                              'creator_id', v.creator_id, 'campaign_id', v.campaign_id, 'earning_id', v.bonus_earning_id, 'org_id', o.id,
                              'cents', v.bonus_reserved_cents);
  end if;
  v_measured_ok := v.views_measured_at is not null and v.views_measured_at >= v_base + make_interval(days => v_day - 1) and v.missing_checks = 0;
  if not v_measured_ok then
    if v.bonus_status = 'reserved' and now() >= v_base + make_interval(days => v_day + 15) then
      update public.campaign_videos set bonus_status = 'missed', bonus_evaluated_at = now(),
        bonus_note = format('No se pudieron medir las views a los %s días.', v_day) where id = v.id;
      return jsonb_build_object('result', 'missed', 'creator_id', v.creator_id, 'campaign_id', v.campaign_id);
    end if;
    return jsonb_build_object('result', case when v_reached then 'reached' else 'waiting_measure' end,
                              'creator_id', v.creator_id, 'campaign_id', v.campaign_id, 'org_id', o.id, 'cents', v.bonus_reserved_cents);
  end if;
  if v.bonus_status = 'pending' then
    perform public.set_earning_status(v.bonus_earning_id, 'available', p_actor, format('Bonus confirmado: el vídeo sigue publicado a los %s días', v_day));
    update public.campaign_videos set bonus_status = 'granted', bonus_evaluated_at = now() where id = v.id;
    return jsonb_build_object('result', 'granted', 'reached', v_reached, 'creator_id', v.creator_id, 'campaign_id', v.campaign_id, 'org_id', o.id,
                              'cents', v.bonus_reserved_cents);
  end if;
  update public.campaign_videos set bonus_status = 'missed', bonus_evaluated_at = now(),
    bonus_note = format('%s views a los %s días; el objetivo era %s.', coalesce(v.views, 0), v_day, v.bonus_target_views) where id = v.id;
  return jsonb_build_object('result', 'missed', 'creator_id', v.creator_id, 'campaign_id', v.campaign_id);
end $$;

-- ---------- 5. Verificación de publicaciones (#298) ----------
alter table public.campaign_videos add column if not exists publication_check_after timestamptz;
comment on column public.campaign_videos.publication_check_after is 'La verificación automática no vuelve a intentar este enlace antes de esta fecha (revisión manual, esperando, error). null = cuanto antes.';
create index if not exists campaign_videos_publication_check_idx on public.campaign_videos (publication_check_after nulls first, publication_submitted_at)
  where status = 'approved' and publication_status = 'submitted';

-- Un enlace nuevo se comprueba cuanto antes.
create or replace function public.campaign_videos_reset_check()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.publication_submitted_at is distinct from old.publication_submitted_at or new.published_url is distinct from old.published_url then
    new.publication_check_after := null;
  end if;
  return new;
end $$;
drop trigger if exists campaign_videos_reset_check on public.campaign_videos;
create trigger campaign_videos_reset_check before update of publication_submitted_at, published_url on public.campaign_videos
  for each row execute function public.campaign_videos_reset_check();

-- ---------- Privilegios ----------
-- Todas las funciones de este archivo solo para service_role (política de la 20261104190000).
do $$
declare f regprocedure;
begin
  foreach f in array array[
    'public.set_payout_status(uuid, text, uuid, text, boolean)'::regprocedure,
    'public.create_payout_batch(uuid[], text, date, bigint, text, text, uuid)'::regprocedure,
    'public.confirm_payout_batch(uuid, uuid)'::regprocedure,
    'public.claim_payout_transfer(uuid, uuid)'::regprocedure,
    'public.finish_payout_transfer(uuid, text, text, uuid)'::regprocedure,
    'public.release_payout_transfer(uuid, uuid, text)'::regprocedure,
    'public.org_reverse_video(uuid, uuid, text, integer)'::regprocedure,
    'public.org_free_balance(uuid)'::regprocedure,
    'public.evaluate_video_bonus(uuid, uuid)'::regprocedure,
    'public.campaign_videos_reset_check()'::regprocedure]
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
