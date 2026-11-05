-- =====================================================================
-- Repaso punta a punta · dinero de vídeos, verificación de publicaciones, views y bonus (frente B):
--  1. Adyen: cada intento de transferencia tiene su propia clave de idempotencia. payouts.transfer_attempt sube al
--     liberar el cobro (Adyen la rechazó o la transferencia falló/se devolvió), así «Pagar con Adyen» después de
--     una transferencia fallida crea una transferencia nueva en vez de recibir la respuesta antigua de Adyen. El
--     reintento de un reclamo atascado (pending:…) usa el mismo intento (misma clave: no se duplica).
--  2. Abono al publicar (pay_on = 'publication') sin saldo:
--     · approve_video exige saldo + crédito − lo comprometido en vídeos aprobados sin pagar de TODA la organización
--       − el precio ≥ 0;
--     · verify_publication ya no falla si, aun así, no hay saldo al verificar: la publicación queda verificada con el
--       pago pendiente (campaign_videos.payment_pending_at) y devuelve no_balance (first = true la primera vez);
--       la tarea programada lo vuelve a intentar (verify_publication sobre el vídeo verificado) hasta que haya saldo.
--     · evaluate_video_bonus no carga el bonus de un vídeo cuyo pago sigue pendiente ('waiting_payment').
--  3. Restaurar una publicación marcada como retirada por error (verify_publication del admin sobre un vídeo
--     'removed'): vuelve a verificada y, si el bonus se anuló por la retirada y su día no ha pasado, se reabre.
--  4. Bonus sin medición: evaluate_video_bonus ya no lo da por perdido solo porque no hay views medidas; espera a
--     que el admin las anote (la bandeja lo cuenta en admin_counts.bonus_unmeasured y lo lista).
--  5. admin_counts (publications_unpaid y bonus_unmeasured): en la 20261105100500_admin_counts.sql.
-- Idempotente (if not exists / create or replace). Mismas firmas; privilegios: solo service_role.
-- =====================================================================

-- ---------- 1. Adyen: intento de transferencia ----------
alter table public.payouts add column if not exists transfer_attempt integer not null default 0;
comment on column public.payouts.transfer_attempt is 'Intento de transferencia con Adyen: forma parte de la clave de idempotencia. Sube cada vez que el cobro se libera (rechazo de Adyen o transferencia fallida).';

-- «Pagar con Adyen»: igual que en la 20261104200000, devolviendo además el intento (clave de idempotencia).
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
  perform public.log_activity(p_actor, 'payout.adyen_claimed', 'payout', p.id::text,
                              jsonb_build_object('retry', v_retry, 'attempt', p.transfer_attempt, 'net_cents', coalesce(p.net_cents, p.amount_cents)));
  return jsonb_build_object('claim', v_claim, 'retry', v_retry, 'attempt', p.transfer_attempt, 'creator_id', p.creator_id,
                            'net_cents', coalesce(p.net_cents, p.amount_cents));
end $$;

-- Resultado de la llamada a Adyen. Si la rechazó (p_ref null) el cobro queda libre y el siguiente intento usa otra clave.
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
        transfer_claimed_at = case when nullif(trim(p_ref), '') is null then null else transfer_claimed_at end,
        transfer_attempt = case when nullif(trim(p_ref), '') is null then transfer_attempt + 1 else transfer_attempt end
    where id = p.id;
  perform public.log_activity(p_actor, case when nullif(trim(p_ref), '') is null then 'payout.adyen_released' else 'payout.adyen_transfer' end,
                              'payout', p.id::text, jsonb_build_object('transfer', p_ref, 'attempt', p.transfer_attempt));
  return jsonb_build_object('transfer', p_ref);
end $$;

-- Adyen confirma que la transferencia no se hizo o se devolvió: el cobro vuelve a estar libre (con nota) y el
-- siguiente «Pagar con Adyen» es un intento nuevo (otra clave de idempotencia).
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
    set transfer_provider_ref = null, transfer_claimed_at = null, transfer_attempt = transfer_attempt + 1,
        admin_note = concat_ws(E'\n', admin_note, to_char(now() at time zone 'Europe/Madrid', 'DD/MM/YYYY') || ': transferencia Adyen ' || p.transfer_provider_ref || ' fallida: ' || trim(p_note))
    where id = p.id;
  perform public.log_activity(p_actor, 'payout.adyen_failed', 'payout', p.id::text,
                              jsonb_build_object('transfer', p.transfer_provider_ref, 'note', p_note, 'attempt', p.transfer_attempt));
  return jsonb_build_object('transfer', p.transfer_provider_ref, 'creator_id', p.creator_id);
end $$;

-- ---------- 2. Publicación verificada con el pago pendiente de saldo ----------
alter table public.campaign_videos add column if not exists payment_pending_at timestamptz;
comment on column public.campaign_videos.payment_pending_at is 'Abono al publicar: la publicación se verificó pero la organización no tenía saldo. Se paga en cuanto lo tenga (tarea programada); null = sin pago pendiente.';
create index if not exists campaign_videos_payment_pending_idx on public.campaign_videos (payment_pending_at)
  where payment_pending_at is not null and earning_id is null;

-- Un vídeo verificado siempre está pagado… salvo que esté esperando saldo de la organización (payment_pending_at).
alter table public.campaign_videos drop constraint if exists videos_values;
alter table public.campaign_videos add constraint videos_values check (
  coalesce(price_cents, 1) > 0 and coalesce(views, 0) >= 0
  and (status <> 'cancelled' or (price_cents is not null and earning_id is not null))
  and (status <> 'approved' or price_cents is not null)
  and (status <> 'approved' or earning_id is not null or coalesce(publication_status, 'pending') <> 'verified' or payment_pending_at is not null)
  and coalesce(bonus_reserved_cents, 0) >= 0 and coalesce(bonus_cents, 1) > 0) not valid;
do $$ begin
  alter table public.campaign_videos validate constraint videos_values;
exception when others then raise warning 'videos_values: %', sqlerrm;
end $$;

-- Aprobar el BORRADOR: igual que en la 20261104180000 salvo el control de saldo con pay_on = 'publication', que
-- descuenta lo ya comprometido en vídeos aprobados sin pagar de todas las campañas de la organización.
create or replace function public.approve_video(p_video uuid, p_actor uuid, p_by text, p_comment text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v public.campaign_videos;
  c public.campaigns;
  a public.campaign_applications;
  o public.organizations;
  v_price int;
  v_spent bigint;
  v_committed bigint;
  v_balance bigint;
  v_unpaid bigint := 0;
  v_approved int;
  v_pay_on text;
  v_pay jsonb;
  v_reserve int := 0;
  v_bonus_status text;
  v_bonus_note text;
  v_cap bigint;
  v_bonus_used bigint;
  v_deadline timestamptz;
begin
  if p_by not in ('org', 'admin') then raise exception 'Actor no válido.'; end if;
  select * into v from public.campaign_videos where id = p_video;
  if not found then raise exception 'Vídeo no encontrado.' using hint = 'not_found'; end if;
  -- Orden de bloqueo: organización → campaña → vídeo (igual que las demás funciones de dinero de la organización).
  select * into o from public.organizations where id = (select org_id from public.campaigns where id = v.campaign_id) for update;
  select * into c from public.campaigns where id = v.campaign_id for update;
  select * into v from public.campaign_videos where id = p_video for update;
  if v.status = 'approved' then raise exception 'Este vídeo ya está aprobado y pagado.' using hint = 'already_approved'; end if;
  if v.status not in ('submitted', 'changes_requested') then raise exception 'Este vídeo ya no está pendiente de revisión.' using hint = 'not_reviewable'; end if;
  if c.status = 'paused' then raise exception 'La campaña está pausada: reanúdala para aprobar vídeos.' using hint = 'campaign_paused'; end if;
  if c.status not in ('approved', 'active', 'finished') then raise exception 'La campaña no está en marcha.' using hint = 'campaign_closed'; end if;

  select * into a from public.campaign_applications
    where id = v.application_id and campaign_id = v.campaign_id and creator_id = v.creator_id;
  if not found or a.status <> 'accepted' or a.agreed_cents is null then
    raise exception 'Este vídeo no corresponde a un creador aceptado en la campaña.' using hint = 'no_agreement';
  end if;
  v_price := a.agreed_cents;

  if c.max_videos_per_creator is not null then
    select count(*) into v_approved from public.campaign_videos where campaign_id = c.id and creator_id = v.creator_id and status = 'approved';
    if v_approved >= c.max_videos_per_creator then
      raise exception 'Este creador ya tiene % de % vídeos aprobados (el máximo de la campaña).', v_approved, c.max_videos_per_creator using hint = 'max_videos';
    end if;
  end if;

  v_spent := public.campaign_spent(c.id);
  v_committed := public.campaign_committed(c.id, v.id);
  if c.budget_cents is not null and v_spent + v_committed + v_price > c.budget_cents then
    if v_committed > 0 then
      raise exception 'No queda bolsa suficiente: quedan % libres (hay % reservados para bonus y vídeos por publicar) y este vídeo cuesta %. Amplía la bolsa desde la cabecera de la campaña o rechaza el vídeo.',
        public.fmt_eur(greatest(c.budget_cents - v_spent - v_committed, 0)), public.fmt_eur(v_committed), public.fmt_eur(v_price) using hint = 'budget_exceeded';
    end if;
    raise exception 'No queda bolsa suficiente: quedan % y este vídeo cuesta %. Amplía la bolsa desde la cabecera de la campaña o rechaza el vídeo.',
      public.fmt_eur(greatest(c.budget_cents - v_spent, 0)), public.fmt_eur(v_price) using hint = 'budget_exceeded';
  end if;

  v_pay_on := public.video_pay_on();
  select coalesce(sum(amount_cents), 0) into v_balance from public.org_transactions where org_id = o.id;
  -- Con abono al publicar, el saldo tiene que cubrir también lo ya aprobado y aún sin pagar en sus campañas: si no,
  -- al verificar la publicación no habría con qué pagar al creador.
  if v_pay_on = 'publication' then
    select coalesce(sum(x.price_cents), 0) into v_unpaid
    from public.campaign_videos x join public.campaigns xc on xc.id = x.campaign_id
    where xc.org_id = o.id and x.status = 'approved' and x.earning_id is null and x.id <> v.id;
  end if;
  if v_balance + o.credit_limit_cents - v_unpaid - v_price < 0 then
    if v_unpaid > 0 then
      raise exception 'No hay saldo suficiente: quedan % y ya hay % comprometidos en vídeos aprobados que se pagan al publicarse; este vídeo cuesta %. Añade saldo o habla con Viralizamos.',
        public.fmt_eur(v_balance), public.fmt_eur(v_unpaid), public.fmt_eur(v_price) using hint = 'insufficient_balance';
    end if;
    raise exception 'No hay saldo suficiente: quedan % y este vídeo cuesta %. Añade saldo o habla con Viralizamos.',
      public.fmt_eur(v_balance), public.fmt_eur(v_price) using hint = 'insufficient_balance';
  end if;

  -- Bonus posible: se reserva en la bolsa (tope: bonus_pool_pct % de la bolsa). Nunca bloquea la aprobación.
  if a.bonus_target_views is not null and coalesce(a.bonus_cents, 0) > 0 then
    if c.budget_cents is null then
      v_reserve := a.bonus_cents;
    else
      v_cap := floor(c.budget_cents * public.commission_pct('bonus_pool_pct', 20) / 100.0);
      v_bonus_used := public.campaign_bonus_charged(c.id)
        + (select coalesce(sum(bonus_reserved_cents), 0) from public.campaign_videos where campaign_id = c.id and status = 'approved' and bonus_status = 'reserved');
      v_reserve := greatest(0, least(a.bonus_cents::bigint, v_cap - v_bonus_used, c.budget_cents - v_spent - v_committed - v_price))::int;
    end if;
    v_bonus_status := case when v_reserve > 0 then 'reserved' else 'void' end;
    v_bonus_note := case when v_reserve = 0 then 'No quedaba bolsa para bonus en la campaña al aprobar el vídeo.'
                         when v_reserve < a.bonus_cents then 'Bonus limitado a lo que quedaba en la bolsa de bonus.' end;
  end if;

  v_deadline := now() + make_interval(days => greatest(1, coalesce(public.campaign_setting('publish_days', '3')::int, 3)));
  update public.campaign_videos
    set status = 'approved', org_comment = nullif(trim(p_comment), ''), decided_by = p_actor, decided_at = now(),
        price_cents = v_price, creator_pct = 0, platform_pct = 0,
        -- Vídeos subidos con enlace antes del flujo de borrador: el enlace pasa directamente a verificación.
        publication_status = case when v.video_url is not null then 'submitted' else 'pending' end,
        published_url = case when v.video_url is not null then v.video_url end,
        platform = case when v.video_url is not null then public.url_platform(v.video_url) end,
        publication_submitted_at = case when v.video_url is not null then now() end,
        publish_deadline_at = v_deadline,
        bonus_target_views = case when v_bonus_status is not null then a.bonus_target_views end,
        bonus_cents = case when v_bonus_status is not null then a.bonus_cents end,
        bonus_reserved_cents = case when v_bonus_status is not null then v_reserve end,
        bonus_status = v_bonus_status, bonus_note = v_bonus_note
    where id = v.id;
  if v_pay_on = 'approval' then
    v_pay := public.pay_video(v.id, p_actor);
  end if;
  perform public.log_activity(p_actor, 'video.approved_by_' || p_by, 'campaign', c.id::text,
                              jsonb_build_object('video', v.id, 'price', v_price, 'earning', v_pay -> 'earning_id', 'referral', v_pay -> 'referral',
                                                 'pay_on', v_pay_on, 'bonus_reserved', v_reserve));
  return jsonb_build_object('earning_id', v_pay -> 'earning_id', 'price_cents', v_price, 'creator_id', v.creator_id, 'campaign_id', c.id,
                            'org_id', o.id, 'referral', v_pay -> 'referral', 'paid', v_pay is not null, 'pay_on', v_pay_on,
                            'budget_cents', c.budget_cents, 'spent_before_cents', v_spent,
                            'spent_cents', v_spent + case when v_pay is not null then v_price else 0 end,
                            'balance_cents', v_balance - case when v_pay is not null then v_price else 0 end,
                            'publish_deadline_at', v_deadline, 'bonus_reserved_cents', v_reserve, 'bonus_target_views', a.bonus_target_views);
end $$;

-- Resultado de la verificación del enlace: automática ('system') o manual ('org' / 'admin'). Con pay_on =
-- 'publication', verificar = pagar; si la organización no tiene saldo, queda verificada con el pago pendiente
-- (no_balance). Sobre un vídeo ya verificado con el pago pendiente, p_ok = true reintenta el pago. Sobre un vídeo
-- retirado ('removed'), el admin con p_ok = true lo restaura (con motivo en p_note).
create or replace function public.verify_publication(p_video uuid, p_actor uuid, p_by text, p_ok boolean, p_checks jsonb, p_note text, p_published_at timestamptz)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v public.campaign_videos;
  c public.campaigns;
  o public.organizations;
  v_pay jsonb;
  v_balance bigint;
  v_no_balance boolean := false;
  v_first boolean := false;
  v_mode text := 'verify';
  v_day int := greatest(1, coalesce(public.campaign_setting('bonus_day', '30')::int, 30));
  v_base timestamptz;
  v_reopened boolean := false;
begin
  if p_by not in ('system', 'org', 'admin') then raise exception 'Actor no válido.'; end if;
  select * into v from public.campaign_videos where id = p_video;
  if not found then raise exception 'Vídeo no encontrado.' using hint = 'not_found'; end if;
  select * into o from public.organizations where id = (select org_id from public.campaigns where id = v.campaign_id) for update;
  select * into c from public.campaigns where id = v.campaign_id for update;
  select * into v from public.campaign_videos where id = p_video for update;
  if v.status <> 'approved' then raise exception 'Este vídeo no está aprobado.' using hint = 'not_approved'; end if;

  if v.publication_status in ('verified', 'removed') then
    if v.publication_status = 'removed' and p_ok and p_by = 'admin' then
      -- Restaurar: la retirada fue un error (p. ej. un fallo puntual de la red al medir).
      if coalesce(trim(p_note), '') = '' then raise exception 'Escribe por qué se restaura la publicación.' using hint = 'no_reason'; end if;
      v_mode := 'restore';
      update public.campaign_videos set publication_status = 'verified', removed_at = null, missing_checks = 0 where id = v.id;
      -- El bonus anulado por la retirada se reabre si su día no ha pasado y cabe en la bolsa (el movimiento
      -- cancelado se queda como estaba: al alcanzar el objetivo se crea otro).
      v_base := coalesce(v.published_at, v.verified_at);
      if v.bonus_status = 'void' and v.bonus_note like 'El vídeo dejó de estar publicado%' and coalesce(v.bonus_reserved_cents, 0) > 0
         and v_base is not null and now() < v_base + make_interval(days => v_day) then
        if c.budget_cents is null
           or public.campaign_spent(c.id) + public.campaign_committed(c.id, v.id) + v.bonus_reserved_cents <= c.budget_cents then
          update public.campaign_videos
            set bonus_status = 'reserved', bonus_earning_id = null, bonus_evaluated_at = null,
                bonus_note = 'Bonus reabierto: la publicación se restauró.'
            where id = v.id;
          v_reopened := true;
        else
          update public.campaign_videos set bonus_note = bonus_note || ' No se pudo reabrir al restaurar la publicación: no queda bolsa.' where id = v.id;
        end if;
      end if;
    elsif p_ok and v.earning_id is null and v.payment_pending_at is not null then
      v_mode := 'retry_payment';
    elsif v.publication_status = 'removed' then
      raise exception 'Este vídeo está marcado como retirado de la red.' using hint = 'removed';
    else
      raise exception 'La publicación ya está verificada.' using hint = 'already_verified';
    end if;
    -- Pago pendiente de saldo: se intenta otra vez.
    if v.earning_id is null and v.payment_pending_at is not null then
      select coalesce(sum(amount_cents), 0) into v_balance from public.org_transactions where org_id = o.id;
      if v_balance + o.credit_limit_cents - v.price_cents < 0 then
        v_no_balance := true;
      else
        v_pay := public.pay_video(v.id, p_actor);
        update public.campaign_videos set payment_pending_at = null where id = v.id;
      end if;
    end if;
    perform public.log_activity(p_actor, case when v_mode = 'restore' then 'video.publication_restored_by_' || p_by
                                              when v_pay is not null then 'video.publication_paid_by_' || p_by
                                              else 'video.publication_payment_retry_by_' || p_by end,
                                'campaign', v.campaign_id::text,
                                jsonb_build_object('video', v.id, 'note', p_note, 'paid', v_pay is not null, 'no_balance', v_no_balance,
                                                   'bonus_reopened', v_reopened));
    return jsonb_build_object('creator_id', v.creator_id, 'campaign_id', v.campaign_id, 'org_id', o.id, 'ok', true, 'mode', v_mode,
                              'paid', v_pay is not null, 'no_balance', v_no_balance, 'first', false, 'price_cents', v.price_cents,
                              'restored', v_mode = 'restore', 'bonus_reopened', v_reopened);
  end if;

  if v.publication_status not in ('submitted', 'failed') or v.published_url is null then
    raise exception 'El creador todavía no ha pegado el enlace de la publicación.' using hint = 'no_link';
  end if;
  -- La verificación automática solo actúa sobre enlaces pendientes (no deshace una decisión manual).
  if p_by = 'system' and v.publication_status <> 'submitted' then return jsonb_build_object('skipped', true); end if;
  if p_ok then
    -- Sin pago previo solo puede estar si se aprobó con pay_on = 'publication'. Sin saldo no se bloquea la
    -- verificación: el pago queda pendiente y se hace en cuanto la organización tenga saldo.
    if v.earning_id is null then
      select coalesce(sum(amount_cents), 0) into v_balance from public.org_transactions where org_id = o.id;
      if v_balance + o.credit_limit_cents - v.price_cents < 0 then
        v_no_balance := true;
        v_first := v.payment_pending_at is null;
      else
        v_pay := public.pay_video(v.id, p_actor);
      end if;
    end if;
    update public.campaign_videos
      set publication_status = 'verified', verified_at = now(), verified_by = p_actor, verification = coalesce(p_checks, verification),
          verification_note = nullif(trim(p_note), ''), published_at = coalesce(p_published_at, published_at, publication_submitted_at), missing_checks = 0,
          payment_pending_at = case when v_no_balance then coalesce(payment_pending_at, now()) else null end
      where id = v.id;
  else
    if coalesce(trim(p_note), '') = '' then raise exception 'Indica qué falla: lo verá el creador.' using hint = 'no_reason'; end if;
    update public.campaign_videos
      set publication_status = 'failed', verification = coalesce(p_checks, verification), verification_note = trim(p_note), verified_by = p_actor, verified_at = null
      where id = v.id;
  end if;
  perform public.log_activity(p_actor, case when p_ok then 'video.publication_verified_by_' else 'video.publication_failed_by_' end || p_by,
                              'campaign', v.campaign_id::text, jsonb_build_object('video', v.id, 'note', p_note, 'paid', v_pay is not null, 'no_balance', v_no_balance));
  if v_first then
    perform public.log_activity(p_actor, 'video.publication_no_balance', 'campaign', v.campaign_id::text,
                                jsonb_build_object('video', v.id, 'price_cents', v.price_cents, 'balance_cents', v_balance));
  end if;
  return jsonb_build_object('creator_id', v.creator_id, 'campaign_id', v.campaign_id, 'org_id', o.id, 'ok', p_ok, 'mode', v_mode,
                            'paid', v_pay is not null, 'no_balance', v_no_balance, 'first', v_first, 'price_cents', v.price_cents,
                            'balance_cents', v_balance);
end $$;

-- ---------- 3 y 4. Bonus ----------
-- Igual que en la 20261104200000, con dos cambios:
--   · objetivo alcanzado con el pago del vídeo aún pendiente de saldo: espera ('waiting_payment'), primero se paga el vídeo;
--   · sin medición reciente a partir del día bonus_day ya no se da por perdido a los 15 días: queda en
--     'waiting_measure' y el admin lo ve en la bandeja (bonus_unmeasured) para anotar las views o marcarlo como retirado.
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
    -- El vídeo aún no está pagado (abono al publicar sin saldo): primero se paga el vídeo, luego el bonus.
    if v.earning_id is null then
      return jsonb_build_object('result', 'waiting_payment', 'creator_id', v.creator_id, 'campaign_id', v.campaign_id, 'org_id', o.id);
    end if;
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
    -- Sin medición no se decide solo: lo decide el admin anotando las views (bandeja: «bonus sin views medidas»).
    return jsonb_build_object('result', case when v_reached then 'reached' else 'waiting_measure' end,
                              'creator_id', v.creator_id, 'campaign_id', v.campaign_id, 'org_id', o.id, 'cents', v.bonus_reserved_cents,
                              'overdue_days', floor(extract(epoch from now() - (v_base + make_interval(days => v_day))) / 86400)::int);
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

-- ---------- 5. Contadores del admin ----------
-- admin_counts (publications_unpaid y bonus_unmeasured) está en la 20261105100500_admin_counts.sql: usa también
-- payouts.invoice_received_at, que añade la 20261105100300.

-- ---------- Privilegios ----------
-- Todas las funciones de este archivo solo para service_role (política de la 20261104190000).
do $$
declare f regprocedure;
begin
  foreach f in array array[
    'public.claim_payout_transfer(uuid, uuid)'::regprocedure,
    'public.finish_payout_transfer(uuid, text, text, uuid)'::regprocedure,
    'public.release_payout_transfer(uuid, uuid, text)'::regprocedure,
    'public.approve_video(uuid, uuid, text, text)'::regprocedure,
    'public.verify_publication(uuid, uuid, text, boolean, jsonb, text, timestamptz)'::regprocedure,
    'public.evaluate_video_bonus(uuid, uuid)'::regprocedure]
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
