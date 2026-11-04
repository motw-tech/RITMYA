-- =====================================================================
-- Funcionalidades nuevas · Pasarela de pago para recargar saldo (#49) y remesas SEPA a creadores (#56).
--  · payment_orders: pedidos de recarga de una organización (Redsys o Adyen). La notificación del banco
--    (webhook con firma verificada) llama a complete_payment_order, que registra el ingreso con su comisión de
--    servicio vía org_transaction, idempotente por el id del pedido (request_id).
--  · payout_batches: remesas SEPA (pain.001.001.03) con los cobros con factura recibida. Al confirmar la remesa
--    los cobros pasan a pagados con la referencia de la remesa.
-- Idempotente (if not exists / create or replace).
-- =====================================================================

-- ---------- Pedidos de recarga ----------
create table if not exists public.payment_orders (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete restrict,
  provider text not null check (provider in ('redsys', 'adyen')),
  order_ref text not null unique,
  amount_cents integer not null check (amount_cents > 0),
  currency text not null default 'EUR' check (currency = 'EUR'),
  status text not null default 'created' check (status in ('created', 'paid', 'failed', 'cancelled')),
  provider_ref text,
  deposit_id uuid references public.org_transactions (id) on delete restrict,
  error text,
  raw jsonb,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  paid_at timestamptz,
  constraint payment_orders_paid check ((status = 'paid') = (paid_at is not null and deposit_id is not null))
);
create index if not exists payment_orders_org_idx on public.payment_orders (org_id, created_at desc);
create index if not exists payment_orders_deposit_idx on public.payment_orders (deposit_id);
create index if not exists payment_orders_created_by_idx on public.payment_orders (created_by);
drop trigger if exists payment_orders_updated_at on public.payment_orders;
create trigger payment_orders_updated_at before update on public.payment_orders for each row execute function public.set_updated_at();
alter table public.payment_orders enable row level security;
grant select on public.payment_orders to authenticated;
drop policy if exists "payment orders: members or admin read" on public.payment_orders;
create policy "payment orders: members or admin read" on public.payment_orders for select to authenticated
  using (org_id in (select public.my_org_ids()) or (select public.is_admin()));

-- Resultado de la notificación del banco. Pagado → ingreso + comisión de servicio (org_transaction, idempotente
-- por request_id = id del pedido). Repetir la misma notificación no duplica nada.
create or replace function public.complete_payment_order(p_order_ref text, p_provider text, p_ok boolean, p_amount_cents integer,
                                                         p_provider_ref text, p_error text, p_raw jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare p public.payment_orders; v_tx jsonb;
begin
  select * into p from public.payment_orders where order_ref = p_order_ref for update;
  if not found then raise exception 'Pedido no encontrado.' using hint = 'not_found'; end if;
  if p.provider <> p_provider then raise exception 'El pedido es de otra pasarela.' using hint = 'bad_provider'; end if;
  if p.status = 'paid' then
    return jsonb_build_object('order_id', p.id, 'status', 'paid', 'duplicate', true, 'org_id', p.org_id);
  end if;
  if not p_ok then
    update public.payment_orders set status = 'failed', error = left(coalesce(nullif(trim(p_error), ''), 'Pago denegado'), 300), raw = p_raw,
                                     provider_ref = coalesce(p_provider_ref, provider_ref)
      where id = p.id;
    perform public.log_activity(p.created_by, 'payment.failed', 'organization', p.org_id::text, jsonb_build_object('order', p.order_ref, 'error', p_error));
    return jsonb_build_object('order_id', p.id, 'status', 'failed', 'duplicate', false, 'org_id', p.org_id);
  end if;
  if p_amount_cents is distinct from p.amount_cents then
    raise exception 'El importe pagado (%) no coincide con el pedido (%).', p_amount_cents, p.amount_cents using hint = 'amount_mismatch';
  end if;
  v_tx := public.org_transaction(p.org_id, 'deposit', p.amount_cents,
                                 format('Recarga con %s · pedido %s', case p.provider when 'redsys' then 'tarjeta (Redsys)' else 'tarjeta (Adyen)' end, p.order_ref),
                                 null, p.created_by, p.id);
  update public.payment_orders
    set status = 'paid', paid_at = now(), deposit_id = (v_tx ->> 'id')::uuid, provider_ref = coalesce(p_provider_ref, provider_ref), raw = p_raw, error = null
    where id = p.id;
  return jsonb_build_object('order_id', p.id, 'status', 'paid', 'duplicate', false, 'org_id', p.org_id, 'amount_cents', p.amount_cents,
                            'fee_cents', (v_tx ->> 'fee_cents')::int, 'deposit_id', v_tx ->> 'id');
end $$;

-- ---------- Remesas SEPA ----------
create table if not exists public.payout_batches (
  id uuid primary key default gen_random_uuid(),
  reference text not null unique,
  status text not null default 'generated' check (status in ('generated', 'confirmed', 'cancelled')),
  execution_date date not null,
  total_cents bigint not null check (total_cents > 0),
  payouts_count integer not null check (payouts_count > 0),
  debtor_iban text,
  xml text not null,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  confirmed_at timestamptz,
  confirmed_by uuid references public.profiles (id) on delete set null,
  cancelled_at timestamptz
);
create index if not exists payout_batches_created_by_idx on public.payout_batches (created_by);
create index if not exists payout_batches_confirmed_by_idx on public.payout_batches (confirmed_by);
alter table public.payout_batches enable row level security;
grant select on public.payout_batches to authenticated;
drop policy if exists "payout batches: admin read" on public.payout_batches;
create policy "payout batches: admin read" on public.payout_batches for select to authenticated using ((select public.is_admin()));

alter table public.payouts add column if not exists batch_id uuid;
alter table public.payouts drop constraint if exists payouts_batch_id_fkey;
alter table public.payouts add constraint payouts_batch_id_fkey foreign key (batch_id) references public.payout_batches (id) on delete restrict;
alter table public.payouts add column if not exists payment_reference text;
alter table public.payouts add column if not exists transfer_provider_ref text;
create index if not exists payouts_batch_idx on public.payouts (batch_id);
comment on column public.payouts.payment_reference is 'Referencia de la transferencia o de la remesa SEPA con la que se pagó.';
comment on column public.payouts.transfer_provider_ref is 'Referencia de la transferencia iniciada por la pasarela (Adyen Transfers).';

-- Crea la remesa con los cobros indicados: todos con factura recibida y fuera de otra remesa abierta.
-- El total lo recalcula la base de datos y tiene que coincidir con el del XML generado.
create or replace function public.create_payout_batch(p_payouts uuid[], p_reference text, p_execution_date date, p_expected_total bigint,
                                                      p_xml text, p_debtor_iban text, p_actor uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_n int; v_total bigint; v_bad int; v_id uuid;
begin
  if coalesce(array_length(p_payouts, 1), 0) = 0 then raise exception 'Elige al menos un cobro.' using hint = 'empty'; end if;
  if coalesce(trim(p_reference), '') = '' or coalesce(trim(p_xml), '') = '' then raise exception 'Faltan datos de la remesa.'; end if;
  if p_execution_date < current_date then raise exception 'La fecha de ejecución no puede ser pasada.' using hint = 'bad_date'; end if;
  perform 1 from public.payouts where id = any(p_payouts) for update;
  select count(*), coalesce(sum(coalesce(net_cents, amount_cents)), 0),
         count(*) filter (where status <> 'invoice_received' or (batch_id is not null and exists (select 1 from public.payout_batches b where b.id = batch_id and b.status = 'generated')))
    into v_n, v_total, v_bad
  from public.payouts where id = any(p_payouts);
  if v_n <> array_length(p_payouts, 1) then raise exception 'Algún cobro no existe.' using hint = 'not_found'; end if;
  if v_bad > 0 then raise exception 'Solo se pueden remesar cobros con factura recibida que no estén en otra remesa abierta.' using hint = 'bad_status'; end if;
  if v_total <> p_expected_total then raise exception 'Los importes han cambiado mientras generabas la remesa. Vuelve a generarla.' using hint = 'race'; end if;
  insert into public.payout_batches (reference, execution_date, total_cents, payouts_count, debtor_iban, xml, created_by)
  values (trim(p_reference), p_execution_date, v_total, v_n, p_debtor_iban, p_xml, p_actor)
  returning id into v_id;
  update public.payouts set batch_id = v_id where id = any(p_payouts);
  perform public.log_activity(p_actor, 'payout_batch.created', 'payout_batch', v_id::text, jsonb_build_object('reference', p_reference, 'payouts', v_n, 'total_cents', v_total));
  return jsonb_build_object('batch_id', v_id, 'total_cents', v_total, 'payouts', v_n);
end $$;

-- Confirmar que el banco ha ejecutado la remesa: cada cobro pasa a pagado (máquina de estados de set_payout_status)
-- con la referencia de la remesa. Los cobros que ya no están en "factura recibida" se dejan como están.
create or replace function public.confirm_payout_batch(p_batch uuid, p_actor uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare b public.payout_batches; p public.payouts; v_paid int := 0; v_skipped int := 0; v_creators jsonb := '[]'::jsonb;
begin
  select * into b from public.payout_batches where id = p_batch for update;
  if not found then raise exception 'Remesa no encontrada.' using hint = 'not_found'; end if;
  if b.status <> 'generated' then raise exception 'Esta remesa ya está %.', case b.status when 'confirmed' then 'confirmada' else 'anulada' end using hint = 'closed'; end if;
  for p in select * from public.payouts where batch_id = b.id order by requested_at loop
    if p.status = 'invoice_received' then
      perform public.set_payout_status(p.id, 'paid', p_actor, 'Remesa SEPA ' || b.reference, false);
      update public.payouts set payment_reference = b.reference where id = p.id;
      v_paid := v_paid + 1;
      v_creators := v_creators || jsonb_build_object('creator_id', p.creator_id, 'net_cents', coalesce(p.net_cents, p.amount_cents));
    else
      v_skipped := v_skipped + 1;
    end if;
  end loop;
  update public.payout_batches set status = 'confirmed', confirmed_at = now(), confirmed_by = p_actor where id = b.id;
  perform public.log_activity(p_actor, 'payout_batch.confirmed', 'payout_batch', b.id::text, jsonb_build_object('reference', b.reference, 'paid', v_paid, 'skipped', v_skipped));
  return jsonb_build_object('paid', v_paid, 'skipped', v_skipped, 'reference', b.reference, 'creators', v_creators);
end $$;

-- Anular una remesa que no se llegó a enviar: los cobros quedan libres para otra.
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
  perform public.log_activity(p_actor, 'payout_batch.cancelled', 'payout_batch', b.id::text, jsonb_build_object('reference', b.reference, 'released', v_n));
  return jsonb_build_object('released', v_n);
end $$;

revoke execute on function public.complete_payment_order(text, text, boolean, integer, text, text, jsonb),
  public.create_payout_batch(uuid[], text, date, bigint, text, text, uuid), public.confirm_payout_batch(uuid, uuid), public.cancel_payout_batch(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.complete_payment_order(text, text, boolean, integer, text, text, jsonb),
  public.create_payout_batch(uuid[], text, date, bigint, text, text, uuid), public.confirm_payout_batch(uuid, uuid), public.cancel_payout_batch(uuid, uuid)
  to service_role;
