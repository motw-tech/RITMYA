-- Auditoría del 01/12/2026:
--   1. Autorreferido de creadores: create_referral_commission compara IBAN, NIF y PayPal del invitado y de quien invita
--      solo al crear la comisión. Si después el invitado pone los datos de cobro de quien le invitó (la misma persona con
--      dos cuentas), la comisión se quedaba. Ahora, al pedir un cobro (creator_request_payout y request_payout, que usa
--      también admin_request_payout), antes de sumar se vuelven a comprobar sus comisiones de referido sin cobrar: si el
--      invitado tiene ahora su mismo IBAN, NIF o PayPal, la comisión pasa a «cancelled» con el motivo en la descripción y
--      en el registro de actividad.
--   2. Dar de baja a un creador de una campaña (removeCreatorFromCampaign) en una sola transacción: antes se actualizaba
--      la propuesta y después, aparte, sus vídeos pendientes; si fallaba lo segundo, la acción decía que había ido bien.

-- ---------- 1. Autorreferido ----------
-- Qué dato de cobro comparten dos fichas (null = ninguno). La misma regla que create_referral_commission.
create or replace function public.fiscal_identity_match(a jsonb, b jsonb)
returns text language sql immutable set search_path = public as $$
  select case
    when nullif(upper(regexp_replace(coalesce(a ->> 'iban', ''), '[\s.-]', '', 'g')), '') =
         upper(regexp_replace(coalesce(b ->> 'iban', ''), '[\s.-]', '', 'g')) then 'iban'
    when nullif(upper(regexp_replace(coalesce(a ->> 'tax_id', ''), '[\s.-]', '', 'g')), '') =
         upper(regexp_replace(coalesce(b ->> 'tax_id', ''), '[\s.-]', '', 'g')) then 'tax_id'
    when nullif(lower(trim(coalesce(a ->> 'paypal_email', ''))), '') =
         lower(trim(coalesce(b ->> 'paypal_email', ''))) then 'paypal'
  end
$$;
revoke all on function public.fiscal_identity_match(jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.fiscal_identity_match(jsonb, jsonb) to service_role;

-- Anula las comisiones de referido sin cobrar de p_creator cuyo invitado comparte ahora con él IBAN, NIF o PayPal.
-- Devuelve cuántas ha anulado. La llaman las funciones de cobro con el bloqueo del cobro ya tomado.
create or replace function public.void_self_referral_commissions(p_creator uuid, p_actor uuid default null)
returns int language plpgsql security definer set search_path = public as $$
declare
  v_fiscal jsonb;
  r record;
  v_match text;
  v_reason text;
  v_n int := 0;
begin
  select fiscal into v_fiscal from public.creators where user_id = p_creator;
  if not found or v_fiscal is null then return 0; end if;
  for r in
    select e.id, e.source_creator_id, e.amount_cents, e.status, e.description, c.fiscal as source_fiscal
      from public.earnings e
      join public.creators c on c.user_id = e.source_creator_id
     where e.creator_id = p_creator and e.kind = 'referral' and e.status in ('pending', 'available') and e.payout_id is null
     order by e.id
     for update of e
  loop
    v_match := public.fiscal_identity_match(r.source_fiscal, v_fiscal);
    continue when v_match is null;
    v_reason := format('Anulada: tu invitado tiene tu mismo %s', case v_match when 'iban' then 'IBAN' when 'tax_id' then 'NIF' else 'PayPal' end);
    update public.earnings
       set status = 'cancelled', available_at = null,
           description = left(case when coalesce(r.description, '') = '' then v_reason else r.description || ' · ' || v_reason end, 5000)
     where id = r.id;
    perform public.log_activity(p_actor, 'referral.self_voided', 'earning', r.id::text,
                                jsonb_build_object('creator_id', p_creator, 'source_creator_id', r.source_creator_id, 'match', v_match,
                                                   'amount_cents', r.amount_cents, 'from', r.status, 'reason', v_reason));
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;
revoke all on function public.void_self_referral_commissions(uuid, uuid) from public, anon, authenticated;
grant execute on function public.void_self_referral_commissions(uuid, uuid) to service_role;

-- creator_request_payout: la de 20261125100000_auditoria_dinero_permisos.sql con la comprobación de autorreferido.
create or replace function public.creator_request_payout(p_creator uuid, p_early_pct numeric, p_min_cents int, p_wait_days int, p_early boolean,
                                                         p_early_min_cents int default 0, p_bank_fee_cents int default 0)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_voided int; v_fiscal jsonb; v_dest text; v_tag text; v_total bigint; v_young bigint; v_n int; v_early_fee int; v_bank_fee int; v_fee int; v_id uuid; v_rows int; v_cut timestamptz;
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
  -- Destino confirmado al pedirlo: el admin paga a este IBAN (y a este usuario de Revolut), aunque luego cambien los datos.
  v_dest := upper(regexp_replace(v_fiscal ->> 'iban', '[\s.-]', '', 'g'));
  v_tag := case when public.is_revolut_iban(v_dest) then nullif(trim(v_fiscal ->> 'revolut_tag'), '') end;
  if exists (select 1 from public.payouts where creator_id = p_creator and status in ('requested', 'invoice_received')) then
    raise exception 'Ya tienes un cobro en curso. Espera a que se pague.' using hint = 'open_payout';
  end if;
  -- Autorreferido (auditoría 01/12/2026): antes de sumar, se anulan sus comisiones de referido de invitados que ahora
  -- tienen su mismo IBAN, NIF o PayPal (al crearse solo se comparó una vez).
  v_voided := public.void_self_referral_commissions(p_creator, null);
  -- Sin cobro anticipado, solo entran los ingresos que ya han cumplido el plazo; los negativos (penalizaciones,
  -- ajustes) entran siempre (auditoría 25/11/2026).
  perform 1 from public.earnings where creator_id = p_creator and status = 'available' and payout_id is null
    and (p_early or amount_cents < 0 or coalesce(available_at, created_at) <= v_cut) for update;
  select coalesce(sum(amount_cents), 0),
         coalesce(sum(amount_cents) filter (where amount_cents > 0 and coalesce(available_at, created_at) > v_cut), 0),
         count(*)
    into v_total, v_young, v_n
    from public.earnings where creator_id = p_creator and status = 'available' and payout_id is null
      and (p_early or amount_cents < 0 or coalesce(available_at, created_at) <= v_cut);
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
  insert into public.payouts (creator_id, amount_cents, fee_pct, fee_cents, bank_fee_cents, net_cents, method, destination, destination_revtag)
  values (p_creator, v_total, case when v_early_fee > 0 then p_early_pct else 0 end, v_fee, v_bank_fee, v_total - v_fee, 'transfer', v_dest, v_tag)
  returning id into v_id;
  update public.earnings set payout_id = v_id
    where creator_id = p_creator and status = 'available' and payout_id is null
      and (p_early or amount_cents < 0 or coalesce(available_at, created_at) <= v_cut);
  get diagnostics v_rows = row_count;
  if v_rows <> v_n then raise exception 'Los movimientos han cambiado mientras pedías el cobro. Vuelve a intentarlo.' using hint = 'race'; end if;
  perform public.log_activity(p_creator, 'payout.requested', 'payout', v_id::text,
                              jsonb_build_object('amount_cents', v_total, 'fee_pct', p_early_pct, 'fee_cents', v_fee, 'early_fee_cents', v_early_fee,
                                                 'bank_fee_cents', v_bank_fee, 'net_cents', v_total - v_fee, 'earnings', v_n, 'self_referrals_voided', v_voided, 'early', p_early,
                                                 'early_cents', v_young, 'wait_days', p_wait_days));
  return jsonb_build_object('payout_id', v_id, 'amount_cents', v_total, 'fee_cents', v_fee, 'early_fee_cents', v_early_fee, 'bank_fee_cents', v_bank_fee,
                            'net_cents', v_total - v_fee, 'earnings', v_n, 'self_referrals_voided', v_voided, 'early', p_early, 'early_cents', v_young);
end $$;
revoke all on function public.creator_request_payout(uuid, numeric, int, int, boolean, int, int) from public, anon, authenticated;
grant execute on function public.creator_request_payout(uuid, numeric, int, int, boolean, int, int) to service_role;

-- request_payout (cobros que crea Ritmya, admin_request_payout): la de 20261117100000_cobro_revolut_banco.sql con la misma
-- comprobación.
create or replace function public.request_payout(p_creator uuid, p_fee_pct numeric, p_min_cents int)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_voided int; v_fiscal jsonb; v_method text; v_dest text; v_total bigint; v_n int; v_fee int; v_id uuid; v_rows int;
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
  -- Autorreferido (auditoría 01/12/2026): antes de sumar, se anulan sus comisiones de referido de invitados que ahora
  -- tienen su mismo IBAN, NIF o PayPal (al crearse solo se comparó una vez).
  v_voided := public.void_self_referral_commissions(p_creator, null);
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
                              jsonb_build_object('amount_cents', v_total, 'fee_pct', p_fee_pct, 'fee_cents', v_fee, 'net_cents', v_total - v_fee, 'earnings', v_n, 'self_referrals_voided', v_voided));
  return jsonb_build_object('payout_id', v_id, 'amount_cents', v_total, 'fee_cents', v_fee, 'net_cents', v_total - v_fee, 'earnings', v_n, 'self_referrals_voided', v_voided);
end $$;
revoke all on function public.request_payout(uuid, numeric, int) from public, anon, authenticated;
grant execute on function public.request_payout(uuid, numeric, int) to service_role;

-- ---------- 2. Baja de un creador de una campaña, atómica ----------
-- Propuesta a «removed» y sus vídeos pendientes a «rejected» en la misma transacción. Bloqueos en el orden de siempre
-- (organización → campaña → propuesta → vídeos). Si algo falla, no cambia nada y la acción devuelve el error.
create or replace function public.remove_creator_from_campaign(p_application uuid, p_actor uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  a public.campaign_applications;
  v_org uuid;
  v_videos int;
begin
  if coalesce(trim(p_reason), '') = '' then raise exception 'Escribe el motivo de la baja.' using hint = 'no_reason'; end if;
  select * into a from public.campaign_applications where id = p_application;
  if not found then raise exception 'No encontrado.' using hint = 'not_found'; end if;
  select org_id into v_org from public.campaigns where id = a.campaign_id;
  perform 1 from public.organizations where id = v_org for update;
  perform 1 from public.campaigns where id = a.campaign_id for update;
  select * into a from public.campaign_applications where id = p_application for update;
  if a.status = 'removed' then raise exception 'Ya está dado de baja.' using hint = 'removed'; end if;
  if a.status <> 'accepted' then raise exception 'Solo se puede dar de baja a creadores que están dentro.' using hint = 'not_accepted'; end if;
  perform 1 from public.campaign_videos where application_id = p_application order by id for update;
  update public.campaign_applications
     set status = 'removed', counter_note = trim(p_reason), decided_by = p_actor, decided_at = now()
   where id = p_application;
  update public.campaign_videos
     set status = 'rejected', org_comment = 'Baja de la campaña: ' || trim(p_reason), decided_by = p_actor, decided_at = now()
   where application_id = p_application and status in ('submitted', 'changes_requested');
  get diagnostics v_videos = row_count;
  return jsonb_build_object('campaign_id', a.campaign_id, 'creator_id', a.creator_id, 'videos_rejected', v_videos);
end $$;
revoke all on function public.remove_creator_from_campaign(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.remove_creator_from_campaign(uuid, uuid, text) to service_role;
