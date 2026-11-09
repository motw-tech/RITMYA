-- Cobro de particulares por PayPal (decisiones del 07/11/2026): un particular (fiscal.kind = 'particular') cobra por
-- PayPal, sin IBAN ni factura; autónomos y sociedades siguen con IBAN y factura. Pedir un cobro exige el destino que
-- toca a cada uno. El admin lo paga con «Pagar sin factura» y la referencia de PayPal.

create or replace function public.payout_destination_ok(p_fiscal jsonb)
returns boolean language sql immutable set search_path = public as $$
  select case
    when coalesce(p_fiscal ->> 'kind', case when (p_fiscal ->> 'is_company')::boolean then 'empresa'
                                            when (p_fiscal ->> 'vat_registered')::boolean then 'autonomo'
                                            else 'particular' end) = 'particular'
      then coalesce(p_fiscal ->> 'paypal_email', '') <> '' or coalesce(p_fiscal ->> 'iban', '') <> ''
    else coalesce(p_fiscal ->> 'iban', '') <> ''
  end
$$;
revoke all on function public.payout_destination_ok(jsonb) from public, anon, authenticated;
grant execute on function public.payout_destination_ok(jsonb) to service_role;

create or replace function public.request_payout(p_creator uuid, p_fee_pct numeric, p_min_cents int)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_fiscal jsonb; v_total bigint; v_n int; v_fee int; v_id uuid; v_rows int;
begin
  if p_fee_pct is null or p_fee_pct < 0 or p_fee_pct >= 100 then raise exception 'Comisión de gestión no válida.'; end if;
  perform pg_advisory_xact_lock(hashtextextended('payout:' || p_creator::text, 0));
  select fiscal into v_fiscal from public.creators where user_id = p_creator;
  if not found then raise exception 'Creador no encontrado.' using hint = 'not_found'; end if;
  if coalesce(v_fiscal ->> 'tax_id', '') = '' or not public.payout_destination_ok(v_fiscal) then
    raise exception 'Antes rellena tus datos de cobro.' using hint = 'no_fiscal';
  end if;
  if exists (select 1 from public.payouts where creator_id = p_creator and status in ('requested', 'invoice_received')) then
    raise exception 'Ya tienes un cobro en curso. Espera a que se pague.' using hint = 'open_payout';
  end if;
  perform 1 from public.earnings where creator_id = p_creator and status = 'available' and payout_id is null for update;
  select coalesce(sum(amount_cents), 0), count(*) into v_total, v_n
    from public.earnings where creator_id = p_creator and status = 'available' and payout_id is null;
  if v_total <= 0 or v_total < coalesce(p_min_cents, 0) then
    raise exception 'El mínimo para pedir un cobro es %.', public.fmt_eur(greatest(coalesce(p_min_cents, 0), 1)) using hint = 'below_minimum';
  end if;
  v_fee := round(v_total * p_fee_pct / 100.0);
  insert into public.payouts (creator_id, amount_cents, fee_pct, fee_cents, net_cents)
  values (p_creator, v_total, p_fee_pct, v_fee, v_total - v_fee)
  returning id into v_id;
  update public.earnings set payout_id = v_id
    where creator_id = p_creator and status = 'available' and payout_id is null;
  get diagnostics v_rows = row_count;
  if v_rows <> v_n then raise exception 'Los movimientos han cambiado mientras pedías el cobro. Vuelve a intentarlo.' using hint = 'race'; end if;
  perform public.log_activity(p_creator, 'payout.requested', 'payout', v_id::text,
                              jsonb_build_object('amount_cents', v_total, 'fee_pct', p_fee_pct, 'fee_cents', v_fee, 'net_cents', v_total - v_fee, 'earnings', v_n));
  return jsonb_build_object('payout_id', v_id, 'amount_cents', v_total, 'fee_cents', v_fee, 'net_cents', v_total - v_fee, 'earnings', v_n);
end $$;

create or replace function public.creator_request_payout(p_creator uuid, p_early_pct numeric, p_min_cents int, p_wait_days int, p_early boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_fiscal jsonb; v_total bigint; v_young bigint; v_n int; v_fee int; v_id uuid; v_rows int; v_cut timestamptz;
begin
  if p_early_pct is null or p_early_pct < 0 or p_early_pct >= 100 then raise exception 'Comisión de cobro anticipado no válida.'; end if;
  if p_wait_days is null or p_wait_days < 0 or p_wait_days > 365 then raise exception 'Plazo de cobro no válido.'; end if;
  v_cut := now() - make_interval(days => p_wait_days);
  perform pg_advisory_xact_lock(hashtextextended('payout:' || p_creator::text, 0));
  select fiscal into v_fiscal from public.creators where user_id = p_creator;
  if not found then raise exception 'Creador no encontrado.' using hint = 'not_found'; end if;
  if coalesce(v_fiscal ->> 'tax_id', '') = '' or not public.payout_destination_ok(v_fiscal) then
    raise exception 'Antes rellena tus datos de cobro.' using hint = 'no_fiscal';
  end if;
  if exists (select 1 from public.payouts where creator_id = p_creator and status in ('requested', 'invoice_received')) then
    raise exception 'Ya tienes un cobro en curso. Espera a que se pague.' using hint = 'open_payout';
  end if;
  -- Sin cobro anticipado, solo entra lo que ya ha cumplido el plazo.
  perform 1 from public.earnings where creator_id = p_creator and status = 'available' and payout_id is null
    and (p_early or coalesce(available_at, created_at) <= v_cut) for update;
  select coalesce(sum(amount_cents), 0), coalesce(sum(amount_cents) filter (where coalesce(available_at, created_at) > v_cut), 0), count(*)
    into v_total, v_young, v_n
    from public.earnings where creator_id = p_creator and status = 'available' and payout_id is null
      and (p_early or coalesce(available_at, created_at) <= v_cut);
  if v_total <= 0 then
    if p_early then
      raise exception 'No tienes saldo disponible para cobrar.' using hint = 'below_minimum';
    end if;
    raise exception 'Todavía no tienes dinero con % días: puedes esperar o pedir el cobro anticipado.', p_wait_days using hint = 'not_matured';
  end if;
  if v_total < coalesce(p_min_cents, 0) then
    raise exception 'El mínimo para pedir un cobro es %.', public.fmt_eur(greatest(coalesce(p_min_cents, 0), 1)) using hint = 'below_minimum';
  end if;
  v_fee := case when p_early then round(v_young * p_early_pct / 100.0) else 0 end;
  insert into public.payouts (creator_id, amount_cents, fee_pct, fee_cents, net_cents)
  values (p_creator, v_total, case when v_fee > 0 then p_early_pct else 0 end, v_fee, v_total - v_fee)
  returning id into v_id;
  update public.earnings set payout_id = v_id
    where creator_id = p_creator and status = 'available' and payout_id is null
      and (p_early or coalesce(available_at, created_at) <= v_cut);
  get diagnostics v_rows = row_count;
  if v_rows <> v_n then raise exception 'Los movimientos han cambiado mientras pedías el cobro. Vuelve a intentarlo.' using hint = 'race'; end if;
  perform public.log_activity(p_creator, 'payout.requested', 'payout', v_id::text,
                              jsonb_build_object('amount_cents', v_total, 'fee_pct', p_early_pct, 'fee_cents', v_fee, 'net_cents', v_total - v_fee,
                                                 'earnings', v_n, 'early', p_early, 'early_cents', v_young, 'wait_days', p_wait_days));
  return jsonb_build_object('payout_id', v_id, 'amount_cents', v_total, 'fee_cents', v_fee, 'net_cents', v_total - v_fee, 'earnings', v_n,
                            'early', p_early, 'early_cents', v_young);
end $$;
