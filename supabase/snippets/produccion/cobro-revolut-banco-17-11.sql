-- Copia de supabase/migrations/20261117100000_cobro_revolut_banco.sql para pegar en producción. Se puede ejecutar más de una vez.
-- Pegar ANTES de desplegar el código que la acompaña (la app ya llama a creator_request_payout con los parámetros nuevos;
-- con la función vieja, pedir un cobro falla).
begin;
-- Cobros del creador (17/11/2026):
--   · Cobro anticipado (antes de payout_wait_days): 7,5 % de lo que aún no los ha cumplido, y solo desde 100 €
--     (p_early_min_cents). El cobro sin comisión sigue con el mínimo del panel (p_min_cents).
--   · A dónde: a Revolut, gratis; a otro banco, 2,5 € por cobro (p_bank_fee_cents), en todos los cobros.
--     Se decide por el IBAN (public.is_revolut_iban). PayPal pasa a «próximamente»: todos cobran a su IBAN,
--     también los particulares (siguen sin factura). Los cobros de PayPal ya pedidos se pagan como estaban, y a las
--     cuentas dadas de baja que solo dejaron PayPal, Ritmya les sigue pagando por PayPal (request_payout).
-- payouts.fee_cents es el total descontado (anticipado + banco); bank_fee_cents, la parte del banco.

alter table public.payouts add column if not exists bank_fee_cents int not null default 0;
alter table public.payouts drop constraint if exists payouts_bank_fee;
alter table public.payouts add constraint payouts_bank_fee check (bank_fee_cents between 0 and fee_cents);
comment on column public.payouts.bank_fee_cents is 'Comisión por transferencia a un banco que no es Revolut (17/11/2026), incluida en fee_cents.';

-- ¿IBAN de Revolut? Por el código de entidad (la misma regla que isRevolutIban en src/lib/creator/fiscal.ts).
create or replace function public.is_revolut_iban(p_iban text)
returns boolean language sql immutable set search_path = public as $$
  with i as (select upper(regexp_replace(coalesce(p_iban, ''), '[\s.-]', '', 'g')) as v)
  select case left(v, 2)
    when 'LT' then substr(v, 5, 5) = '32500'
    when 'ES' then substr(v, 5, 4) = '1583'
    when 'FR' then substr(v, 5, 5) = '28233'
    when 'IE' then substr(v, 5, 4) = 'REVO'
    when 'GB' then substr(v, 5, 4) = 'REVO'
    else false
  end from i
$$;
revoke all on function public.is_revolut_iban(text) from public, anon, authenticated;
grant execute on function public.is_revolut_iban(text) to service_role;

-- Cobro que crea Ritmya para cuentas dadas de baja o suspendidas (admin_request_payout): esas personas ya no pueden
-- poner su IBAN, así que si solo dejaron PayPal se les sigue pagando por PayPal. Con IBAN, siempre transferencia.
-- payout_destination_ok no cambia (sigue aceptando PayPal de particulares) por este caso; el creador que pide su
-- cobro desde el panel necesita IBAN (lo comprueba creator_request_payout).
create or replace function public.request_payout(p_creator uuid, p_fee_pct numeric, p_min_cents int)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_fiscal jsonb; v_method text; v_dest text; v_total bigint; v_n int; v_fee int; v_id uuid; v_rows int;
begin
  if p_fee_pct is null or p_fee_pct < 0 or p_fee_pct >= 100 then raise exception 'Comisión de gestión no válida.'; end if;
  perform pg_advisory_xact_lock(hashtextextended('payout:' || p_creator::text, 0));
  select fiscal into v_fiscal from public.creators where user_id = p_creator;
  if not found then raise exception 'Creador no encontrado.' using hint = 'not_found'; end if;
  if coalesce(v_fiscal ->> 'tax_id', '') = '' or not public.payout_destination_ok(v_fiscal) then
    raise exception 'Antes rellena tus datos de cobro.' using hint = 'no_fiscal';
  end if;
  -- Método y destino confirmados al pedirlo: el admin paga a estos, aunque luego cambien los datos de cobro.
  v_method := case when coalesce(v_fiscal ->> 'iban', '') <> '' then 'transfer' else 'paypal' end;
  v_dest := case when v_method = 'paypal' then lower(trim(v_fiscal ->> 'paypal_email')) else upper(regexp_replace(v_fiscal ->> 'iban', '[\s.-]', '', 'g')) end;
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
  insert into public.payouts (creator_id, amount_cents, fee_pct, fee_cents, net_cents, method, destination)
  values (p_creator, v_total, p_fee_pct, v_fee, v_total - v_fee, v_method, v_dest)
  returning id into v_id;
  update public.earnings set payout_id = v_id
    where creator_id = p_creator and status = 'available' and payout_id is null;
  get diagnostics v_rows = row_count;
  if v_rows <> v_n then raise exception 'Los movimientos han cambiado mientras pedías el cobro. Vuelve a intentarlo.' using hint = 'race'; end if;
  perform public.log_activity(p_creator, 'payout.requested', 'payout', v_id::text,
                              jsonb_build_object('amount_cents', v_total, 'fee_pct', p_fee_pct, 'fee_cents', v_fee, 'net_cents', v_total - v_fee, 'earnings', v_n));
  return jsonb_build_object('payout_id', v_id, 'amount_cents', v_total, 'fee_cents', v_fee, 'net_cents', v_total - v_fee, 'earnings', v_n);
end $$;

drop function if exists public.creator_request_payout(uuid, numeric, int, int, boolean);
create or replace function public.creator_request_payout(p_creator uuid, p_early_pct numeric, p_min_cents int, p_wait_days int, p_early boolean,
                                                         p_early_min_cents int default 0, p_bank_fee_cents int default 0)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_fiscal jsonb; v_dest text; v_total bigint; v_young bigint; v_n int; v_early_fee int; v_bank_fee int; v_fee int; v_id uuid; v_rows int; v_cut timestamptz;
begin
  if p_early_pct is null or p_early_pct < 0 or p_early_pct >= 100 then raise exception 'Comisión de cobro anticipado no válida.'; end if;
  if p_wait_days is null or p_wait_days < 0 or p_wait_days > 365 then raise exception 'Plazo de cobro no válido.'; end if;
  if p_bank_fee_cents is null or p_bank_fee_cents < 0 or p_bank_fee_cents > 5000 then raise exception 'Comisión de transferencia no válida.'; end if;
  v_cut := now() - make_interval(days => p_wait_days);
  perform pg_advisory_xact_lock(hashtextextended('payout:' || p_creator::text, 0));
  select fiscal into v_fiscal from public.creators where user_id = p_creator;
  if not found then raise exception 'Creador no encontrado.' using hint = 'not_found'; end if;
  -- Todos cobran a su IBAN (PayPal, próximamente): sin IBAN no se puede pedir, aunque tenga un email de PayPal guardado.
  if coalesce(v_fiscal ->> 'tax_id', '') = '' or coalesce(v_fiscal ->> 'iban', '') = '' then
    raise exception 'Antes rellena tus datos de cobro (con tu IBAN).' using hint = 'no_fiscal';
  end if;
  -- Destino confirmado al pedirlo: el admin paga a este IBAN, aunque luego cambien los datos de cobro.
  v_dest := upper(regexp_replace(v_fiscal ->> 'iban', '[\s.-]', '', 'g'));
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
  -- El mínimo del anticipado solo cuenta si de verdad hay algo con menos días (si no, es un cobro sin comisión).
  if p_early and v_young > 0 and v_total < coalesce(p_early_min_cents, 0) then
    raise exception 'El cobro anticipado es a partir de %.', public.fmt_eur(p_early_min_cents) using hint = 'below_early_minimum';
  end if;
  v_early_fee := case when p_early then round(v_young * p_early_pct / 100.0) else 0 end;
  v_bank_fee := case when public.is_revolut_iban(v_dest) then 0 else p_bank_fee_cents end;
  v_fee := v_early_fee + v_bank_fee;
  if v_fee >= v_total then
    raise exception 'El importe no cubre las comisiones del cobro.' using hint = 'below_minimum';
  end if;
  insert into public.payouts (creator_id, amount_cents, fee_pct, fee_cents, bank_fee_cents, net_cents, method, destination)
  values (p_creator, v_total, case when v_early_fee > 0 then p_early_pct else 0 end, v_fee, v_bank_fee, v_total - v_fee, 'transfer', v_dest)
  returning id into v_id;
  update public.earnings set payout_id = v_id
    where creator_id = p_creator and status = 'available' and payout_id is null
      and (p_early or coalesce(available_at, created_at) <= v_cut);
  get diagnostics v_rows = row_count;
  if v_rows <> v_n then raise exception 'Los movimientos han cambiado mientras pedías el cobro. Vuelve a intentarlo.' using hint = 'race'; end if;
  perform public.log_activity(p_creator, 'payout.requested', 'payout', v_id::text,
                              jsonb_build_object('amount_cents', v_total, 'fee_pct', p_early_pct, 'fee_cents', v_fee, 'early_fee_cents', v_early_fee,
                                                 'bank_fee_cents', v_bank_fee, 'net_cents', v_total - v_fee, 'earnings', v_n, 'early', p_early,
                                                 'early_cents', v_young, 'wait_days', p_wait_days));
  return jsonb_build_object('payout_id', v_id, 'amount_cents', v_total, 'fee_cents', v_fee, 'early_fee_cents', v_early_fee, 'bank_fee_cents', v_bank_fee,
                            'net_cents', v_total - v_fee, 'earnings', v_n, 'early', p_early, 'early_cents', v_young);
end $$;
revoke all on function public.creator_request_payout(uuid, numeric, int, int, boolean, int, int) from public, anon, authenticated;
grant execute on function public.creator_request_payout(uuid, numeric, int, int, boolean, int, int) to service_role;
commit;
