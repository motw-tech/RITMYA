-- =====================================================================
-- Repaso punta a punta · pagos a creadores, remesas, Adyen y libro de dinero (frente E).
--  1. Doble pago con una aprobación pendiente (E1): create_payout_batch y claim_payout_transfer rechazan los cobros
--     con una petición «Pagado» o «Pagar con Adyen» pendiente de otra persona (money_approvals, payload.id = cobro).
--  2. Remesas «generada» y «enviada al banco» (E2): payout_batches.sent_at. Anular una remesa ya enviada pasa por la
--     doble aprobación (money_approvals.kind 'payout_batch_cancel', en la app). set_payout_status ya no sugiere
--     «anula antes la remesa».
--  3. Transferencia devuelta (E3): return_payout pasa un cobro pagado a «factura recibida» (o «pedido» si no tenía
--     factura), libera la remesa y la transferencia, y sus movimientos vuelven a disponibles reservados en el mismo
--     cobro (sin nueva comisión). money_approvals.kind 'payout_return'.
--  4. Devolución a la organización (E4): org_transaction('refund') exige saldo − comprometido ≥ importe.
--  5. Bonus a cargo de la organización (E5): add_earning cuenta lo comprometido en la bolsa y, con abono al publicar,
--     lo aprobado sin pagar de toda la organización al mirar el saldo.
--  6. Referidos (E6, E7): la «primera campaña» es la del primer movimiento de vídeo o bonus no cancelado del invitado;
--     un bonus sin campaña pagado por Viralizamos (premio del ranking, bonus de la plataforma) no genera referido.
--  7. Conciliación (E8, E12): referidos vivos cuyo movimiento de origen está cancelado; video_unpaid ya no marca los
--     vídeos verificados esperando saldo (payment_pending_at) ni los aprobados sin publicar con abono al publicar
--     (aunque pay_on haya cambiado después: se mira el pay_on con el que se aprobó, guardado en el registro).
--  8. Pasarela (E9): payment_incidents.kind admite 'favorable' (devolución fallida, contracargo revertido…).
--  9. Remesa (E10): la fecha de ejecución se compara con la fecha de Madrid.
-- Idempotente (if not exists / create or replace). Mismas firmas; return_payout es nueva. Solo service_role.
-- =====================================================================

-- ---------- Tipos de aprobación y de incidencia ----------
alter table public.money_approvals drop constraint if exists money_approvals_kind_check;
alter table public.money_approvals add constraint money_approvals_kind_check
  check (kind in ('payout_paid', 'earning', 'org_transaction', 'payout_batch_confirm', 'payout_adyen',
                  'org_tx_reverse', 'earning_status', 'org_credit', 'dual_approval_config', 'strike_penalty',
                  'payout_batch_cancel', 'payout_return'));

alter table public.payment_incidents drop constraint if exists payment_incidents_kind_check;
alter table public.payment_incidents add constraint payment_incidents_kind_check
  check (kind in ('amount_mismatch', 'not_found', 'bad_provider', 'refund', 'chargeback', 'cancellation', 'favorable', 'other'));

-- Peticiones pendientes por cobro (payload.id) para las comprobaciones de remesa y Adyen.
create index if not exists money_approvals_pending_payout_idx on public.money_approvals ((payload ->> 'id'))
  where status = 'pending' and kind in ('payout_paid', 'payout_adyen', 'payout_return');

-- ---------- 2. Remesa enviada al banco ----------
alter table public.payout_batches add column if not exists sent_at timestamptz;
comment on column public.payout_batches.sent_at is 'Cuándo se marcó la remesa como enviada al banco. null = generada sin enviar: se puede anular sin aprobación.';
-- Las remesas abiertas de antes de esta columna no se sabe si se enviaron: por prudencia, como enviadas.
update public.payout_batches set sent_at = created_at where status = 'generated' and sent_at is null;

-- ---------- 1. Cobros: máquina de estados (igual que en la 20261104200000, con otro mensaje en la remesa) ----------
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

-- ---------- 1, 9. Remesa: sin cobros con un pago pendiente de aprobación; fecha de Madrid ----------
create or replace function public.create_payout_batch(p_payouts uuid[], p_reference text, p_execution_date date, p_expected_total bigint,
                                                      p_xml text, p_debtor_iban text, p_actor uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_n int; v_total bigint; v_bad int; v_adyen int; v_approval int; v_id uuid;
begin
  if coalesce(array_length(p_payouts, 1), 0) = 0 then raise exception 'Elige al menos un cobro.' using hint = 'empty'; end if;
  if coalesce(trim(p_reference), '') = '' or coalesce(trim(p_xml), '') = '' then raise exception 'Faltan datos de la remesa.'; end if;
  if p_execution_date < (now() at time zone 'Europe/Madrid')::date then raise exception 'La fecha de ejecución no puede ser pasada.' using hint = 'bad_date'; end if;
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
  select count(*) into v_approval from public.money_approvals a
   where a.status = 'pending' and a.kind in ('payout_paid', 'payout_adyen') and a.payload ->> 'id' in (select x::text from unnest(p_payouts) x);
  if v_approval > 0 then
    raise exception '% cobro(s) tienen un pago pendiente de aprobación (Bandeja → Aprobaciones de dinero): no se pueden remesar hasta que se decida.', v_approval
      using hint = 'approval_pending';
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

-- ---------- 2. Anular una remesa (la doble aprobación de una ya enviada la pide la app) ----------
create or replace function public.cancel_payout_batch(p_batch uuid, p_actor uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare b public.payout_batches; v_n int;
begin
  select * into b from public.payout_batches where id = p_batch for update;
  if not found then raise exception 'Remesa no encontrada.' using hint = 'not_found'; end if;
  if b.status <> 'generated' then raise exception 'Solo se anula una remesa que no está confirmada.' using hint = 'closed'; end if;
  update public.payouts set batch_id = null where batch_id = b.id and status <> 'paid';
  get diagnostics v_n = row_count;
  update public.payout_batches set status = 'cancelled', cancelled_at = now() where id = b.id;
  perform public.log_activity(p_actor, 'payout_batch.cancelled', 'payout_batch', b.id::text,
                              jsonb_build_object('reference', b.reference, 'released', v_n, 'was_sent', b.sent_at is not null));
  return jsonb_build_object('released', v_n, 'reference', b.reference, 'was_sent', b.sent_at is not null);
end $$;

-- ---------- 1. «Pagar con Adyen»: igual que en la 20261105100100, sin pagos pendientes de aprobación ----------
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
  -- La petición que se está ejecutando ya no está pendiente (se reclama antes de ejecutarla).
  if exists (select 1 from public.money_approvals a
             where a.status = 'pending' and a.kind in ('payout_paid', 'payout_adyen') and a.payload ->> 'id' = p.id::text) then
    raise exception 'Este cobro tiene un pago pendiente de aprobación (Bandeja → Aprobaciones de dinero): espera a que se decida.' using hint = 'approval_pending';
  end if;
  v_retry := p.transfer_provider_ref like 'pending:%' and p.transfer_claimed_at < now() - interval '10 minutes';
  if p.transfer_provider_ref is not null and not v_retry then
    raise exception 'Este cobro ya tiene una transferencia iniciada.' using hint = 'already_started';
  end if;
  v_claim := 'pending:' || gen_random_uuid();
  update public.payouts set transfer_provider_ref = v_claim, transfer_claimed_at = now() where id = p.id;
  perform public.log_activity(p_actor, 'payout.adyen_claimed', 'payout', p.id::text,
                              jsonb_build_object('retry', v_retry, 'attempt', p.transfer_attempt, 'net_cents', coalesce(p.net_cents, p.amount_cents)));
  return jsonb_build_object('claim', v_claim, 'retry', v_retry, 'attempt', p.transfer_attempt, 'creator_id', p.creator_id,
                            'net_cents', coalesce(p.net_cents, p.amount_cents));
end $$;

-- ---------- 3. Transferencia devuelta ----------
-- El banco (SEPA) o Adyen devuelve una transferencia ya marcada como pagada: el cobro vuelve a estar pendiente de
-- pago con los mismos movimientos (sin nueva comisión), fuera de la remesa y sin transferencia de Adyen.
create or replace function public.return_payout(p_payout uuid, p_actor uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare p public.payouts; v_to text; v_rows int;
begin
  if coalesce(trim(p_reason), '') = '' then
    raise exception 'Escribe qué ha pasado con la transferencia: se lo enviamos al creador.' using hint = 'no_reason';
  end if;
  select * into p from public.payouts where id = p_payout for update;
  if not found then raise exception 'Cobro no encontrado.' using hint = 'not_found'; end if;
  if p.status <> 'paid' then
    raise exception 'Solo se puede marcar como devuelta la transferencia de un cobro pagado.' using hint = 'not_paid';
  end if;
  if exists (select 1 from public.payouts x where x.creator_id = p.creator_id and x.id <> p.id and x.status in ('requested', 'invoice_received')) then
    raise exception 'El creador ya tiene otro cobro abierto: recházalo antes (su saldo vuelve a estar disponible) y vuelve a marcar esta transferencia como devuelta.'
      using hint = 'other_open';
  end if;
  v_to := case when p.invoice_path is not null then 'invoice_received' else 'requested' end;
  update public.earnings set status = 'available', available_at = coalesce(available_at, now())
    where payout_id = p.id and status = 'paid';
  get diagnostics v_rows = row_count;
  update public.payouts
    set status = v_to, paid_at = null, paid_by = null, batch_id = null, payment_reference = null,
        transfer_provider_ref = null, transfer_claimed_at = null,
        transfer_attempt = case when p.transfer_provider_ref is not null then transfer_attempt + 1 else transfer_attempt end,
        admin_note = concat_ws(E'\n', admin_note, to_char(now() at time zone 'Europe/Madrid', 'DD/MM/YYYY') || ': transferencia devuelta'
                               || coalesce(' (' || p.payment_reference || ')', '') || ': ' || trim(p_reason))
    where id = p.id;
  perform public.log_activity(p_actor, 'payout.returned', 'payout', p.id::text,
                              jsonb_build_object('from', 'paid', 'to', v_to, 'reason', p_reason, 'payment_reference', p.payment_reference,
                                                 'batch_id', p.batch_id, 'transfer', p.transfer_provider_ref, 'net_cents', p.net_cents, 'earnings', v_rows));
  return jsonb_build_object('creator_id', p.creator_id, 'amount_cents', p.amount_cents, 'fee_cents', p.fee_cents,
                            'net_cents', coalesce(p.net_cents, p.amount_cents), 'to', v_to, 'payment_reference', p.payment_reference, 'earnings', v_rows);
end $$;

-- ---------- 6. Referidos ----------
-- Igual que en la 20261104090200, con dos cambios: la «primera campaña» es la del primer movimiento de vídeo o bonus
-- no cancelado del invitado (por fecha; a igual fecha, uno ya existente antes que el que se está evaluando), y un
-- bonus sin campaña pagado por Viralizamos no genera comisión.
create or replace function public.create_referral_commission(p_earning uuid, p_actor uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  e public.earnings;
  v_sponsor uuid;
  v_name text;
  v_first boolean;
  v_first_campaign uuid;
  v_first_name text;
  v_pct numeric;
  v_cents int;
  v_id uuid;
begin
  select * into e from public.earnings where id = p_earning;
  if not found or e.kind not in ('video', 'bonus') or e.amount_cents <= 0 or e.status = 'cancelled' then return null; end if;
  if e.campaign_id is null and e.cost_bearer = 'viralizamos' then return null; end if;
  select referred_by, display_name into v_sponsor, v_name from public.creators where user_id = e.creator_id;
  if v_sponsor is null then return null; end if;
  select x.campaign_id, x.campaign_name into v_first_campaign, v_first_name
  from public.earnings x
  where x.creator_id = e.creator_id and x.kind in ('video', 'bonus') and x.status <> 'cancelled'
    and (x.campaign_id is not null or x.campaign_name is not null)
    and not (x.campaign_id is null and x.cost_bearer = 'viralizamos')
  order by x.created_at, (x.id = e.id), x.id
  limit 1;
  v_first := coalesce((e.campaign_id is not null and e.campaign_id = v_first_campaign)
                      or (e.campaign_id is null and v_first_campaign is null and e.campaign_name is not null and e.campaign_name = v_first_name), false);
  v_pct := case when v_first then public.commission_pct('referral_first_pct', 5) else public.commission_pct('referral_lifetime_pct', 2.5) end;
  v_cents := round(e.amount_cents * v_pct / 100.0);
  if v_cents <= 0 then return null; end if;
  insert into public.earnings (creator_id, kind, amount_cents, campaign_name, campaign_id, video_id, description, status, available_at,
                               source_creator_id, source_earning_id, created_by)
  values (v_sponsor, 'referral', v_cents, e.campaign_name, e.campaign_id, e.video_id,
          format('%s %% de %s (%s)', trim(to_char(v_pct, 'FM990.0#')), coalesce(v_name, 'tu invitado'), case when v_first then 'primera campaña' else 'de por vida' end),
          e.status, e.available_at, e.creator_id, e.id, p_actor)
  on conflict (source_earning_id) where kind = 'referral' do nothing
  returning id into v_id;
  if v_id is null then return null; end if;
  return jsonb_build_object('earning_id', v_id, 'creator_id', v_sponsor, 'cents', v_cents, 'pct', v_pct, 'first', v_first);
end $$;

-- ---------- 5. Bonus manual a cargo de la organización ----------
-- Igual que en la 20261104090200, salvo los controles de bolsa (gastado + comprometido) y de saldo (con abono al
-- publicar, menos lo aprobado sin pagar de toda la organización, como approve_video).
create or replace function public.add_earning(p_creator uuid, p_kind text, p_cents int, p_status text, p_campaign uuid, p_sound text,
                                              p_description text, p_cost_bearer text, p_actor uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare c public.campaigns; o public.organizations; v_balance bigint; v_spent bigint; v_committed bigint; v_unpaid bigint := 0;
        v_id uuid; v_ref jsonb; v_name text; v_bearer text;
begin
  if p_kind not in ('bonus', 'adjustment') then raise exception 'Solo se pueden añadir bonus o ajustes a mano.' using hint = 'bad_kind'; end if;
  if p_status not in ('pending', 'available') then raise exception 'Estado no válido.'; end if;
  if p_cents is null or p_cents = 0 then raise exception 'El importe no puede ser 0.' using hint = 'zero'; end if;
  if p_kind = 'bonus' and p_cents < 0 then raise exception 'Un bonus tiene que ser positivo. Para quitar dinero usa un ajuste.' using hint = 'negative_bonus'; end if;
  if p_kind = 'adjustment' and coalesce(trim(p_description), '') = '' then
    raise exception 'Escribe el motivo del ajuste: el creador lo verá en sus movimientos.' using hint = 'no_reason';
  end if;
  v_bearer := case when p_kind = 'bonus' then coalesce(p_cost_bearer, 'viralizamos') else p_cost_bearer end;
  if v_bearer is not null and v_bearer not in ('org', 'viralizamos') then raise exception 'Indica quién paga.'; end if;
  if v_bearer = 'org' and p_campaign is null then raise exception 'Para cargarlo a la organización elige la campaña.' using hint = 'no_campaign'; end if;
  if v_bearer = 'org' and p_kind <> 'bonus' then raise exception 'Solo los bonus se cargan a la organización.'; end if;
  if not exists (select 1 from public.creators where user_id = p_creator) then raise exception 'Creador no encontrado.' using hint = 'not_found'; end if;

  if p_campaign is not null then
    select * into o from public.organizations where id = (select org_id from public.campaigns where id = p_campaign) for update;
    select * into c from public.campaigns where id = p_campaign for update;
    if not found then raise exception 'Campaña no encontrada.' using hint = 'not_found'; end if;
  end if;

  if v_bearer = 'org' then
    v_spent := public.campaign_spent(c.id);
    v_committed := public.campaign_committed(c.id);
    if c.budget_cents is not null and v_spent + v_committed + p_cents > c.budget_cents then
      if v_committed > 0 then
        raise exception 'No queda bolsa suficiente en la campaña: quedan % libres (hay % reservados para bonus y vídeos por publicar) y el bonus es de %.',
          public.fmt_eur(greatest(c.budget_cents - v_spent - v_committed, 0)), public.fmt_eur(v_committed), public.fmt_eur(p_cents) using hint = 'budget_exceeded';
      end if;
      raise exception 'No queda bolsa suficiente en la campaña: quedan % y el bonus es de %.',
        public.fmt_eur(greatest(c.budget_cents - v_spent, 0)), public.fmt_eur(p_cents) using hint = 'budget_exceeded';
    end if;
    select coalesce(sum(amount_cents), 0) into v_balance from public.org_transactions where org_id = o.id;
    if public.video_pay_on() = 'publication' then
      select coalesce(sum(x.price_cents), 0) into v_unpaid
      from public.campaign_videos x join public.campaigns xc on xc.id = x.campaign_id
      where xc.org_id = o.id and x.status = 'approved' and x.earning_id is null;
    end if;
    if v_balance + o.credit_limit_cents - v_unpaid - p_cents < 0 then
      if v_unpaid > 0 then
        raise exception 'La organización no tiene saldo suficiente: quedan % y ya hay % comprometidos en vídeos aprobados que se pagan al publicarse; el bonus es de %.',
          public.fmt_eur(v_balance), public.fmt_eur(v_unpaid), public.fmt_eur(p_cents) using hint = 'insufficient_balance';
      end if;
      raise exception 'La organización no tiene saldo suficiente: quedan % y el bonus es de %.', public.fmt_eur(v_balance), public.fmt_eur(p_cents) using hint = 'insufficient_balance';
    end if;
  end if;

  insert into public.earnings (creator_id, kind, amount_cents, campaign_name, campaign_id, sound, description, status, available_at, cost_bearer, created_by)
  values (p_creator, p_kind, p_cents, c.name, c.id, nullif(trim(p_sound), ''), nullif(trim(p_description), ''), p_status,
          case when p_status = 'available' then now() end, v_bearer, p_actor)
  returning id into v_id;

  if v_bearer = 'org' then
    select display_name into v_name from public.creators where user_id = p_creator;
    insert into public.org_transactions (org_id, kind, amount_cents, reason, campaign_id, earning_id, budget_used_cents, created_by)
    values (o.id, 'charge', -p_cents, 'Bonus de ' || coalesce(v_name, 'creador') || coalesce(' · ' || nullif(trim(p_description), ''), ''), c.id, v_id, p_cents, p_actor);
  end if;

  v_ref := public.create_referral_commission(v_id, p_actor);
  perform public.log_activity(p_actor, 'earning.add', 'earning', v_id::text,
                              jsonb_build_object('creator_id', p_creator, 'kind', p_kind, 'cents', p_cents, 'campaign_id', p_campaign, 'cost_bearer', v_bearer, 'referral', v_ref));
  return jsonb_build_object('earning_id', v_id, 'referral', v_ref, 'charged_org', v_bearer = 'org');
end $$;

-- ---------- 4. Saldo de la organización: devolución sin tocar lo comprometido ----------
-- Igual que en la 20261104090200, salvo la devolución: saldo − comprometido (reservas de bonus y vídeos aprobados
-- sin pagar de todas sus campañas, campaign_committed) tiene que cubrir el importe.
create or replace function public.org_transaction(p_org uuid, p_kind text, p_cents int, p_reason text, p_service_pct numeric, p_actor uuid, p_request_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare o public.organizations; v_id uuid; v_fee int := 0; v_pct numeric; v_balance bigint; v_committed bigint := 0; v_existing public.org_transactions;
begin
  if p_kind not in ('deposit', 'refund', 'adjustment') then raise exception 'Tipo de movimiento no válido.'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Escribe el motivo: lo verá la organización.' using hint = 'no_reason'; end if;
  if p_cents is null or p_cents = 0 then raise exception 'El importe no puede ser 0.' using hint = 'zero'; end if;
  if p_kind = 'deposit' and p_cents < 0 then raise exception 'Un ingreso tiene que ser positivo. Para quitar saldo usa una devolución o un ajuste.' using hint = 'bad_sign'; end if;
  if p_kind = 'refund' and p_cents > 0 then raise exception 'Una devolución resta saldo: indica el importe en negativo.' using hint = 'bad_sign'; end if;
  select * into o from public.organizations where id = p_org for update;
  if not found then raise exception 'Organización no encontrada.' using hint = 'not_found'; end if;
  if p_request_id is not null then
    select * into v_existing from public.org_transactions where request_id = p_request_id;
    if found then
      return jsonb_build_object('id', v_existing.id, 'duplicate', true, 'balance_cents', public.org_balance(p_org));
    end if;
  end if;
  select coalesce(sum(amount_cents), 0) into v_balance from public.org_transactions where org_id = p_org;
  if p_kind = 'refund' then
    select coalesce(sum(public.campaign_committed(c.id)), 0) into v_committed from public.campaigns c where c.org_id = p_org;
    if v_balance - v_committed + p_cents < 0 then
      if v_committed > 0 then
        raise exception 'No se puede devolver %: el saldo es % y hay % comprometidos en vídeos aprobados sin pagar y bonus reservados. Como máximo puedes devolver %.',
          public.fmt_eur(-p_cents), public.fmt_eur(v_balance), public.fmt_eur(v_committed), public.fmt_eur(greatest(v_balance - v_committed, 0))
          using hint = 'insufficient_balance';
      end if;
      raise exception 'No hay saldo suficiente para devolver %: el saldo es %.', public.fmt_eur(-p_cents), public.fmt_eur(v_balance) using hint = 'insufficient_balance';
    end if;
  end if;
  if p_kind = 'deposit' then
    v_pct := coalesce(p_service_pct, o.service_pct);
    if v_pct < 0 or v_pct >= 100 then raise exception 'El %% de servicio tiene que estar entre 0 y 99.'; end if;
    v_fee := round(p_cents * v_pct / 100.0);
  end if;
  insert into public.org_transactions (org_id, kind, amount_cents, reason, service_pct, request_id, created_by)
  values (p_org, p_kind, p_cents, trim(p_reason), v_pct, p_request_id, p_actor)
  returning id into v_id;
  if v_fee > 0 then
    insert into public.org_transactions (org_id, kind, amount_cents, reason, parent_id, service_pct, created_by)
    values (p_org, 'fee', -v_fee, format('%s %% de servicio sobre el ingreso de %s', trim(to_char(v_pct, 'FM990.##')), public.fmt_eur(p_cents)), v_id, v_pct, p_actor);
  end if;
  perform public.log_activity(p_actor, 'org.tx_' || p_kind, 'organization', p_org::text,
                              jsonb_build_object('tx', v_id, 'cents', p_cents, 'reason', p_reason, 'service_pct', v_pct, 'fee_cents', v_fee));
  return jsonb_build_object('id', v_id, 'fee_cents', v_fee, 'service_pct', v_pct, 'duplicate', false, 'balance_cents', v_balance + p_cents - v_fee);
end $$;

-- ---------- 7. Conciliación ----------
-- Igual que en la 20261104210000, más los referidos vivos con el origen cancelado, y video_unpaid sin falsos
-- positivos: no cuenta los verificados esperando saldo (payment_pending_at) ni los aprobados sin publicar que se
-- aprobaron con abono al publicar (el pay_on de la aprobación queda en el registro: video.approved_by_*).
create or replace function public.reconciliation_report()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_issues jsonb := '[]'::jsonb;
begin
  if not (public.is_service() or public.is_admin()) then raise exception 'Sin permiso.' using errcode = '42501'; end if;
  -- Cobros cuyo importe no coincide con los movimientos reservados.
  v_issues := v_issues || coalesce((select jsonb_agg(jsonb_build_object('type', 'payout_amount', 'payout_id', p.id, 'amount_cents', p.amount_cents, 'earnings_cents', s.total))
    from public.payouts p join lateral (select coalesce(sum(e.amount_cents), 0) as total from public.earnings e where e.payout_id = p.id) s on true
    where p.status <> 'rejected' and p.amount_cents <> s.total), '[]'::jsonb);
  -- Cobros pagados con movimientos sin marcar como pagados.
  v_issues := v_issues || coalesce((select jsonb_agg(jsonb_build_object('type', 'payout_paid_earnings', 'payout_id', p.id))
    from public.payouts p where p.status = 'paid' and exists (select 1 from public.earnings e where e.payout_id = p.id and e.status <> 'paid')), '[]'::jsonb);
  -- Movimientos de vídeo o bonus a cargo de la organización cuya bolsa consumida no coincide con el importe.
  v_issues := v_issues || coalesce((select jsonb_agg(jsonb_build_object('type', 'earning_charge', 'earning_id', e.id, 'kind', e.kind, 'status', e.status, 'amount_cents', e.amount_cents, 'charged_cents', s.used))
    from public.earnings e join lateral (select coalesce(sum(t.budget_used_cents), 0) as used, count(*) as n from public.org_transactions t where t.earning_id = e.id) s on true
    where (e.kind = 'video' or (e.kind = 'bonus' and e.cost_bearer = 'org'))
      and s.used <> case when e.status = 'cancelled' then 0 else e.amount_cents end), '[]'::jsonb);
  -- Vídeos aprobados sin pago: verificados (y no esperando saldo), o sin publicar cuando el abono es al aprobar y
  -- no se aprobaron con abono al publicar.
  v_issues := v_issues || coalesce((select jsonb_agg(jsonb_build_object('type', 'video_unpaid', 'video_id', v.id, 'publication_status', v.publication_status))
    from public.campaign_videos v
    where v.status = 'approved' and v.earning_id is null and v.payment_pending_at is null
      and (v.publication_status = 'verified'
           or (public.video_pay_on() = 'approval'
               and not exists (select 1 from public.activity_log l
                               where l.object_type = 'campaign' and l.object_id = v.campaign_id::text and l.action like 'video.approved_by_%'
                                 and l.details ->> 'video' = v.id::text and l.details ->> 'pay_on' = 'publication')))), '[]'::jsonb);
  -- Organizaciones por debajo de su límite de crédito.
  v_issues := v_issues || coalesce((select jsonb_agg(jsonb_build_object('type', 'org_negative', 'org_id', o.id, 'name', o.name, 'balance_cents', b.balance, 'credit_limit_cents', o.credit_limit_cents))
    from public.organizations o join lateral (select coalesce(sum(t.amount_cents), 0) as balance from public.org_transactions t where t.org_id = o.id) b on true
    where b.balance + o.credit_limit_cents < 0), '[]'::jsonb);
  -- Campañas que han gastado más que su bolsa.
  v_issues := v_issues || coalesce((select jsonb_agg(jsonb_build_object('type', 'campaign_overspent', 'campaign_id', c.id, 'name', c.name, 'budget_cents', c.budget_cents, 'spent_cents', public.campaign_spent(c.id)))
    from public.campaigns c where c.budget_cents is not null and public.campaign_spent(c.id) > c.budget_cents), '[]'::jsonb);
  -- Comisiones de referido vivas cuyo movimiento de origen se canceló (estaban en un cobro o pagadas: ajuste a mano).
  v_issues := v_issues || coalesce((select jsonb_agg(jsonb_build_object('type', 'referral_orphan', 'earning_id', r.id, 'status', r.status, 'amount_cents', r.amount_cents,
                                                                        'source_earning_id', r.source_earning_id, 'creator_id', r.creator_id))
    from public.earnings r join public.earnings s on s.id = r.source_earning_id
    where r.kind = 'referral' and r.status <> 'cancelled' and s.status = 'cancelled'), '[]'::jsonb);
  -- Incidencias de la pasarela sin resolver: dinero cobrado sin abonar, devoluciones o contracargos (#309).
  v_issues := v_issues || coalesce((select jsonb_agg(jsonb_build_object('type', 'payment_incident', 'incident_id', i.id, 'kind', i.kind, 'provider', i.provider,
                                                                        'order_ref', i.order_ref, 'amount_cents', i.amount_cents, 'created_at', i.created_at))
    from public.payment_incidents i where i.resolved_at is null), '[]'::jsonb);
  return jsonb_build_object('ok', jsonb_array_length(v_issues) = 0, 'issues', v_issues, 'checked_at', now());
end $$;

-- ---------- Privilegios ----------
-- Solo service_role (política de la 20261104190000).
do $$
declare f regprocedure;
begin
  foreach f in array array[
    'public.set_payout_status(uuid, text, uuid, text, boolean)'::regprocedure,
    'public.create_payout_batch(uuid[], text, date, bigint, text, text, uuid)'::regprocedure,
    'public.cancel_payout_batch(uuid, uuid)'::regprocedure,
    'public.claim_payout_transfer(uuid, uuid)'::regprocedure,
    'public.return_payout(uuid, uuid, text)'::regprocedure,
    'public.create_referral_commission(uuid, uuid)'::regprocedure,
    'public.add_earning(uuid, text, integer, text, uuid, text, text, text, uuid)'::regprocedure,
    'public.org_transaction(uuid, text, integer, text, numeric, uuid, uuid)'::regprocedure,
    'public.reconciliation_report()'::regprocedure]
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
