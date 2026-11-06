-- Modelo de comisiones acordado en la reunión del 06/11/2026:
--  · Sobreprecio al creador: el creador pide X y la bolsa paga X + creator_markup_pct % (10 %); con CPM, el CPM es lo
--    que paga el artista y el creador recibe ese precio sin el sobreprecio. La propuesta guarda lo
--    que paga la bolsa (lo que ve el artista) y su % (markup_pct, fijo desde la primera propuesta; 0 en las antiguas).
--    Al pagar el vídeo, el creador recibe su parte y la diferencia queda en el cargo como margin_cents.
--  · Cobro del creador: sin comisión lo que lleva 30 días disponible (payout_wait_days); si pide antes, se descuenta
--    early_payout_pct (7,5 %) solo de lo que aún no ha cumplido los 30 días. Sustituye al 10 % de gestión al retirar.

-- ---------- 1. Columnas y parámetros ----------
alter table public.campaign_applications add column if not exists markup_pct numeric(5,2);
comment on column public.campaign_applications.markup_pct is 'Sobreprecio de Ritmya sobre lo que pide el creador (%), fijado en la primera propuesta. Los importes de la propuesta son lo que paga la bolsa; el creador recibe importe × 100 / (100 + markup_pct).';
update public.campaign_applications set markup_pct = 0 where markup_pct is null;
alter table public.org_transactions add column if not exists margin_cents bigint;
comment on column public.org_transactions.margin_cents is 'Parte del cargo de un vídeo que es margen de Ritmya (sobreprecio): no llega al creador.';

update public.config
   set value = jsonb_build_object('creator_markup_pct', 10, 'early_payout_pct', 7.5, 'payout_wait_days', 30) || value
 where key = 'commissions';

create or replace function public.creator_markup_pct()
returns numeric language sql stable security definer set search_path = public as $$
  select greatest(0, least(100, public.commission_pct('creator_markup_pct', 10)));
$$;

-- Lo que paga la bolsa por lo que pide el creador, y al revés (redondeo al céntimo).
create or replace function public.artist_price_cents(p_creator_cents int, p_markup numeric)
returns int language sql immutable as $$
  select case when p_creator_cents is null then null else round(p_creator_cents * (100 + coalesce(p_markup, 0)) / 100.0)::int end;
$$;
create or replace function public.creator_share_cents(p_artist_cents int, p_markup numeric)
returns int language sql immutable as $$
  select case when p_artist_cents is null then null else round(p_artist_cents * 100.0 / (100 + coalesce(p_markup, 0)))::int end;
$$;

-- ---------- 2. Propuestas ----------
create or replace function public.apply_to_campaign(p_creator uuid, p_campaign uuid, p_cents int, p_message text, p_platform public.platform default 'tiktok')
returns jsonb language plpgsql security definer set search_path = public as $$
declare c public.campaigns; a public.campaign_applications; v_id uuid; v_avail text; v_update boolean := false; v_markup numeric; v_cents int;
begin
  if p_cents is null or p_cents < 100 then raise exception 'Indica tu precio por vídeo en euros.' using hint = 'bad_price'; end if;
  perform public.assert_creator_active(p_creator);
  select * into c from public.campaigns where id = p_campaign for update;
  if not found then raise exception 'Esta campaña no admite creadores ahora mismo.' using hint = 'campaign_closed'; end if;
  v_avail := public.campaign_availability(p_campaign);
  perform public.raise_unavailable(v_avail, c.end_date);
  if not (p_platform = any (c.platforms)) then
    raise exception 'Esta campaña no se publica en esa red.' using hint = 'bad_platform';
  end if;
  if not public.creator_has_linked(p_creator, p_platform) then
    raise exception 'Primero vincula tu cuenta de % en Cuentas vinculadas.', public.platform_label(p_platform) using hint = 'not_linked';
  end if;
  select * into a from public.campaign_applications where campaign_id = p_campaign and creator_id = p_creator for update;
  -- p_cents es lo que pide el creador; se guarda lo que paga la bolsa (con el sobreprecio de Ritmya). El % se fija
  -- con la primera propuesta y no cambia (si cambia el parámetro, vale para las propuestas nuevas).
  v_markup := coalesce(a.markup_pct, public.creator_markup_pct());
  v_cents := public.artist_price_cents(p_cents, v_markup);
  if found then
    if a.status = 'accepted' then raise exception 'Ya estás dentro de esta campaña.' using hint = 'already_in'; end if;
    if a.status = 'rejected' then raise exception 'Esta campaña ya rechazó tu propuesta.' using hint = 'rejected'; end if;
    if a.status = 'removed' then raise exception 'Te dieron de baja de esta campaña; no puedes volver a proponer.' using hint = 'removed'; end if;
    v_update := a.status in ('requested', 'countered');
    update public.campaign_applications
      set status = 'requested', proposed_cents = v_cents, counter_cents = null, agreed_cents = null, counter_note = null,
          message = nullif(trim(p_message), ''), decided_at = null, decided_by = null, deadline_at = null, platform = p_platform
      where id = a.id returning id into v_id;
  else
    insert into public.campaign_applications (campaign_id, creator_id, status, proposed_cents, message, platform, markup_pct)
    values (p_campaign, p_creator, 'requested', v_cents, nullif(trim(p_message), ''), p_platform, v_markup)
    returning id into v_id;
  end if;
  perform public.log_activity(p_creator, 'application.proposed', 'campaign', p_campaign::text,
                              jsonb_build_object('cents', p_cents, 'artist_cents', v_cents, 'markup_pct', v_markup, 'platform', p_platform, 'update', v_update));
  return jsonb_build_object('application_id', v_id, 'updated', v_update);
end $$;


create or replace function public.campaign_applications_cpm_price()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_cpm numeric; v_price int;
begin
  select cpm_eur into v_cpm from public.campaigns where id = new.campaign_id;
  if v_cpm is null then return new; end if;
  if new.status = 'countered'
     and (tg_op = 'INSERT' or old.status is distinct from 'countered' or old.counter_cents is distinct from new.counter_cents) then
    raise exception 'Esta campaña tiene un CPM fijo: el precio de cada creador sale de su media de views y no se negocia. Acepta o rechaza la propuesta.'
      using hint = 'cpm_fixed';
  end if;
  if new.status = 'requested'
     and (tg_op = 'INSERT' or old.status is distinct from 'requested' or old.proposed_cents is distinct from new.proposed_cents
          or old.platform is distinct from new.platform) then
    v_price := public.campaign_cpm_price_cents(new.campaign_id, new.creator_id, new.platform);
    if v_price is null then
      raise exception 'Esta campaña paga por CPM: el precio sale de tu media de views y aún no la tenemos medida en %. Vincula y mide tu cuenta en Cuentas vinculadas.',
        public.platform_label(new.platform) using hint = 'no_median';
    end if;
    -- El CPM de la campaña es lo que paga el artista: la propuesta guarda ese precio y el creador recibe su parte
    -- (precio sin el sobreprecio, creator_share_cents).
    new.markup_pct := coalesce(new.markup_pct, public.creator_markup_pct());
    new.proposed_cents := v_price;
    new.counter_cents := null;
  end if;
  return new;
end $$;


-- ---------- 3. Pago del vídeo y conciliación ----------
create or replace function public.pay_video(p_video uuid, p_actor uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v public.campaign_videos; c public.campaigns; o public.organizations; v_balance bigint; v_name text; v_earning uuid; v_ref jsonb; v_markup numeric; v_creator int;
begin
  select * into v from public.campaign_videos where id = p_video;
  if v.earning_id is not null then raise exception 'Este vídeo ya está pagado.' using hint = 'already_paid'; end if;
  if v.price_cents is null or v.price_cents <= 0 then raise exception 'El vídeo no tiene precio acordado.' using hint = 'no_agreement'; end if;
  if public.creator_deleted(v.creator_id) then
    update public.campaign_videos
      set status = 'rejected', org_comment = 'El creador dio de baja su cuenta: este vídeo no se paga.',
          publish_deadline_at = null, payment_pending_at = null, payment_retry_at = null,
          bonus_status = case when bonus_status in ('reserved', 'pending') then 'void' else bonus_status end,
          bonus_note = case when bonus_status in ('reserved', 'pending') then 'Cuenta dada de baja: sin bonus.' else bonus_note end,
          bonus_evaluated_at = case when bonus_status in ('reserved', 'pending') then now() else bonus_evaluated_at end
      where id = v.id;
    perform public.log_activity(p_actor, 'video.released_on_deletion', 'campaign', v.campaign_id::text,
                                jsonb_build_object('video', v.id, 'creator', v.creator_id, 'price_cents', v.price_cents, 'from', 'pay_video'));
    return null;
  end if;
  select * into c from public.campaigns where id = v.campaign_id;
  select * into o from public.organizations where id = c.org_id;
  select coalesce(sum(amount_cents), 0) into v_balance from public.org_transactions where org_id = o.id;
  if v_balance + o.credit_limit_cents - v.price_cents < 0 then
    raise exception 'No hay saldo suficiente: quedan % y este vídeo cuesta %. Añade saldo o habla con Viralizamos.',
      public.fmt_eur(v_balance), public.fmt_eur(v.price_cents) using hint = 'insufficient_balance';
  end if;
  select display_name into v_name from public.creators where user_id = v.creator_id;
  -- La bolsa paga el precio acordado (con el sobreprecio); el creador recibe su parte y la diferencia es el margen de
  -- Ritmya, que queda anotado en el cargo (margin_cents) para que la conciliación cuadre.
  select coalesce(markup_pct, 0) into v_markup from public.campaign_applications where id = v.application_id;
  v_creator := public.creator_share_cents(v.price_cents, coalesce(v_markup, 0));
  insert into public.earnings (creator_id, kind, campaign_name, campaign_id, sound, description, amount_cents, status, available_at, video_id, created_by)
  values (v.creator_id, 'video', c.name, c.id,
          case when c.song_title is not null then trim(coalesce(c.artist_name, '') || ' – ' || c.song_title) end,
          'Vídeo aprobado · ' || public.fmt_eur(v_creator), v_creator, 'available', now(), v.id, p_actor)
  returning id into v_earning;
  insert into public.org_transactions (org_id, kind, amount_cents, reason, campaign_id, video_id, earning_id, budget_used_cents, margin_cents, created_by)
  values (o.id, 'charge', -v.price_cents, 'Vídeo aprobado de ' || coalesce(v_name, 'creador'), c.id, v.id, v_earning, v.price_cents,
          nullif(v.price_cents - v_creator, 0), p_actor);
  update public.campaign_videos set earning_id = v_earning where id = v.id;
  v_ref := public.create_referral_commission(v_earning, p_actor);
  return jsonb_build_object('earning_id', v_earning, 'price_cents', v.price_cents, 'creator_cents', v_creator, 'referral', v_ref, 'org_id', o.id);
end $$;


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
    from public.earnings e join lateral (select coalesce(sum(t.budget_used_cents), 0) as used, coalesce(sum(t.margin_cents), 0) as margin, count(*) as n from public.org_transactions t where t.earning_id = e.id) s on true
    where (e.kind = 'video' or (e.kind = 'bonus' and e.cost_bearer = 'org'))
      -- Con sobreprecio (#reunión 06/11), el cargo es lo que recibe el creador más el margen de Ritmya.
      and s.used <> case when e.status = 'cancelled' then 0 else e.amount_cents + s.margin end), '[]'::jsonb);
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
  -- Comisiones de referido vivas cuyo movimiento de origen se canceló (estaban en un cobro o pagadas: ajuste a mano),
  -- salvo las que el admin ya marcó como compensadas (resolve_referral_orphan).
  v_issues := v_issues || coalesce((select jsonb_agg(jsonb_build_object('type', 'referral_orphan', 'earning_id', r.id, 'status', r.status, 'amount_cents', r.amount_cents,
                                                                        'source_earning_id', r.source_earning_id, 'creator_id', r.creator_id))
    from public.earnings r join public.earnings s on s.id = r.source_earning_id
    where r.kind = 'referral' and r.status <> 'cancelled' and s.status = 'cancelled' and r.reconciled_at is null), '[]'::jsonb);
  -- Incidencias de la pasarela sin resolver: dinero cobrado sin abonar, devoluciones o contracargos (#309).
  v_issues := v_issues || coalesce((select jsonb_agg(jsonb_build_object('type', 'payment_incident', 'incident_id', i.id, 'kind', i.kind, 'provider', i.provider,
                                                                        'order_ref', i.order_ref, 'amount_cents', i.amount_cents, 'created_at', i.created_at))
    from public.payment_incidents i where i.resolved_at is null), '[]'::jsonb);
  return jsonb_build_object('ok', jsonb_array_length(v_issues) = 0, 'issues', v_issues, 'checked_at', now());
end $$;


-- ---------- 4. Cobro del creador: a 30 días sin comisión o antes con el 7,5 % ----------
-- request_payout(uuid, numeric, int) se mantiene (cobros con un % sobre todo; la usa el admin con 0 %).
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
  if coalesce(v_fiscal ->> 'tax_id', '') = '' or coalesce(v_fiscal ->> 'iban', '') = '' then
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

-- El admin pide el cobro de cuentas dadas de baja o bloqueadas: todo lo disponible, sin comisión.
create or replace function public.admin_request_payout(p_creator uuid, p_actor uuid, p_fee_pct numeric)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r jsonb;
begin
  if not exists (select 1 from public.creators where user_id = p_creator) then
    raise exception 'Creador no encontrado.' using hint = 'not_found';
  end if;
  if not public.creator_deleted(p_creator)
     and not exists (select 1 from public.profiles where id = p_creator and status = 'suspended') then
    raise exception 'Esta cuenta no está dada de baja ni bloqueada: el creador pide el cobro desde su panel.' using hint = 'not_deleted';
  end if;
  r := public.request_payout(p_creator, 0, 1);
  perform public.log_activity(p_actor, 'payout.requested_by_admin', 'payout', r ->> 'payout_id',
                              r || jsonb_build_object('creator', p_creator));
  return r;
end $$;

-- Cuánto puede cobrar ya sin comisión y cuánto con cobro anticipado (para la pantalla Mi dinero).
create or replace function public.creator_payout_quote(p_creator uuid, p_wait_days int)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_cut timestamptz := now() - make_interval(days => greatest(coalesce(p_wait_days, 30), 0)); r jsonb;
begin
  if not (public.is_service() or public.is_admin() or p_creator = auth.uid()) then
    raise exception 'Sin permiso.' using errcode = '42501';
  end if;
  select jsonb_build_object(
    'matured_cents', coalesce(sum(amount_cents) filter (where coalesce(available_at, created_at) <= v_cut), 0),
    'young_cents', coalesce(sum(amount_cents) filter (where coalesce(available_at, created_at) > v_cut), 0),
    'next_matures_at', min(coalesce(available_at, created_at)) filter (where coalesce(available_at, created_at) > v_cut) + make_interval(days => greatest(coalesce(p_wait_days, 30), 0)))
    into r
    from public.earnings where creator_id = p_creator and status = 'available' and payout_id is null;
  return r;
end $$;

-- ---------- Privilegios ----------
do $$
declare f regprocedure;
begin
  foreach f in array array[
    'public.creator_markup_pct()'::regprocedure,
    'public.artist_price_cents(int, numeric)'::regprocedure,
    'public.creator_share_cents(int, numeric)'::regprocedure,
    'public.creator_request_payout(uuid, numeric, int, int, boolean)'::regprocedure,
    'public.creator_payout_quote(uuid, int)'::regprocedure]
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
