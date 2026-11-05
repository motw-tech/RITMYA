-- =====================================================================
-- Repaso punta a punta · admin: campañas y dinero.
--  1. «Pedir otra factura» (cobro con factura recibida → pedido): la nota es obligatoria (la recibe el creador por
--     correo) y la factura rechazada deja de estar en el cobro (invoice_path e invoice_number vacíos), así que el
--     creador puede subir otra y el admin no paga con la antigua. La ruta anterior queda en el registro.
--     El resto de set_payout_status es la versión de la 20261105110100_pagos_libro.
-- Idempotente (create or replace). Misma firma; solo service_role.
-- =====================================================================

create or replace function public.set_payout_status(p_payout uuid, p_status text, p_actor uuid, p_note text, p_without_invoice boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare p public.payouts; b public.payout_batches; v_rows int; v_ok boolean; v_new_invoice boolean;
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
      raise exception 'Este cobro está en la remesa SEPA %: se marca como pagado al confirmar la remesa.', b.reference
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
  -- Pedir otra factura: el creador tiene que saber qué falla.
  v_new_invoice := p.status = 'invoice_received' and p_status = 'requested';
  if v_new_invoice and coalesce(length(trim(p_note)), 0) < 3 then
    raise exception 'Escribe en la nota qué falla en la factura: se la enviamos al creador.' using hint = 'note_required';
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
        -- La factura rechazada sale del cobro: el creador sube otra (attach_payout_invoice) y no se paga con la antigua.
        invoice_path = case when v_new_invoice then null else invoice_path end,
        invoice_number = case when v_new_invoice then null else invoice_number end,
        admin_note = case when nullif(trim(p_note), '') is null then admin_note
                          else concat_ws(E'\n', admin_note, to_char(now() at time zone 'Europe/Madrid', 'DD/MM/YYYY') || ': ' || trim(p_note)) end
    where id = p.id;
  perform public.log_activity(p_actor, 'payout.' || p_status, 'payout', p.id::text,
                              jsonb_build_object('from', p.status, 'note', p_note, 'without_invoice', p.status = 'requested' and p_status = 'paid',
                                                 'amount_cents', p.amount_cents, 'net_cents', p.net_cents, 'batch_id', p.batch_id,
                                                 'transfer', p.transfer_provider_ref)
                              || case when v_new_invoice then jsonb_build_object('old_invoice_path', p.invoice_path, 'old_invoice_number', p.invoice_number) else '{}'::jsonb end);
  return jsonb_build_object('creator_id', p.creator_id, 'amount_cents', p.amount_cents, 'fee_cents', p.fee_cents,
                            'net_cents', coalesce(p.net_cents, p.amount_cents), 'from', p.status, 'to', p_status);
end $$;

-- ---------- Privilegios ----------
-- Solo service_role (política de la 20261104190000).
revoke execute on function public.set_payout_status(uuid, text, uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.set_payout_status(uuid, text, uuid, text, boolean) to service_role;
