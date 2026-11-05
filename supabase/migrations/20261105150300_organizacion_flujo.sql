-- =====================================================================
-- Repaso de punta a punta · flujo de la organización.
--
--  1. approve_video: el plazo para publicar cuenta desde el inicio de la campaña si aún no ha empezado
--     (publish_deadline_at = greatest(ahora, inicio en hora de Madrid) + publish_days). Devuelve además lo
--     comprometido en la bolsa antes y después (committed_before_cents / committed_cents: aprobados sin pagar y
--     bonus reservados) para que los avisos del 80/100 % y «Bolsa agotada» cuenten gastado + comprometido también
--     con pay_on = 'publication', donde aprobar no gasta pero sí ocupa la bolsa.
--  2. extend_campaign_budget: idempotente con p_request_id (campaign_budget_requests.request_id, único): un doble
--     envío de «Ampliar bolsa» devuelve la ampliación ya hecha (duplicate = true) en vez de ampliarla dos veces.
--     La firma cambia (nuevo parámetro con valor por defecto): se borra la de 4 parámetros y se crea la de 5.
-- Las funciones redefinidas copian entera su última versión (se indica cuál) y cambian solo lo descrito.
-- Idempotente (create or replace / if not exists). SECURITY DEFINER con search_path fijo, solo service_role.
-- =====================================================================

-- ---------- 2. Columna: identificador del envío de «Ampliar bolsa» ----------
alter table public.campaign_budget_requests add column if not exists request_id uuid;
create unique index if not exists campaign_budget_requests_request_id_key on public.campaign_budget_requests (request_id) where request_id is not null;

-- ---------- 1. Aprobar un vídeo ----------
-- Igual que en la 20261105100100_verificacion_pagos.sql, salvo el plazo para publicar (desde el inicio de la campaña
-- si aún no ha empezado) y committed_before_cents / committed_cents en la respuesta.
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
  v_publish_days int;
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

  -- Plazo para publicar: publish_days desde ahora o, si la campaña aún no ha empezado, desde su inicio (00:00 en
  -- Madrid): el creador no debe publicar antes del inicio y no puede perder días por ello.
  v_publish_days := greatest(1, coalesce(public.campaign_setting('publish_days', '3')::int, 3));
  v_deadline := greatest(now(), coalesce(c.start_date::timestamp at time zone 'Europe/Madrid', now())) + make_interval(days => v_publish_days);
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
                            'committed_before_cents', v_committed,
                            'committed_cents', v_committed + v_reserve + case when v_pay is null then v_price else 0 end,
                            'balance_cents', v_balance - case when v_pay is not null then v_price else 0 end,
                            'publish_deadline_at', v_deadline, 'bonus_reserved_cents', v_reserve, 'bonus_target_views', a.bonus_target_views);
end $$;

-- ---------- 2. Ampliar la bolsa ----------
-- Igual que en la 20261105100400_artista.sql, salvo p_request_id: si ese envío ya se registró, se devuelve tal cual
-- (duplicate = true) sin ampliar otra vez.
drop function if exists public.extend_campaign_budget(uuid, integer, uuid, text);
create or replace function public.extend_campaign_budget(p_campaign uuid, p_cents int, p_actor uuid, p_note text, p_request_id uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare c public.campaigns; v_free bigint; v_credit bigint; v_id uuid; v_pending public.campaign_budget_requests; v_dup public.campaign_budget_requests;
begin
  if p_cents is null or p_cents < 100 then raise exception 'Indica cuánto quieres añadir (mínimo 1 €).' using hint = 'bad_amount'; end if;
  if p_cents > 100000000 then raise exception 'Importe demasiado alto.' using hint = 'bad_amount'; end if;
  select * into c from public.campaigns where id = p_campaign;
  if not found then raise exception 'Campaña no encontrada.' using hint = 'not_found'; end if;
  select coalesce(credit_limit_cents, 0) into v_credit from public.organizations where id = c.org_id for update;
  select * into c from public.campaigns where id = p_campaign for update;
  -- Doble envío (doble clic, reintento): con la organización bloqueada, el segundo ve la fila del primero.
  if p_request_id is not null then
    select * into v_dup from public.campaign_budget_requests where request_id = p_request_id;
    if found then
      if v_dup.campaign_id <> c.id then raise exception 'Envío no válido.' using hint = 'bad_request'; end if;
      v_free := public.org_free_balance(c.org_id);
      return jsonb_build_object('applied', v_dup.status = 'applied', 'duplicate', true, 'request_id', v_dup.id, 'budget_cents', c.budget_cents,
                                'free_cents', v_free, 'credit_cents', v_credit,
                                'missing_cents', case when v_dup.status = 'applied' then null else greatest(v_dup.amount_cents - greatest(v_free + v_credit, 0), 0) end);
    end if;
  end if;
  if c.status not in ('approved', 'active', 'paused') then
    raise exception 'Solo se amplía la bolsa de campañas aprobadas o en marcha (antes, cambia la bolsa editando la campaña).' using hint = 'bad_status';
  end if;
  if c.budget_cents is null then raise exception 'Esta campaña no tiene bolsa: el único límite es tu saldo.' using hint = 'no_budget'; end if;
  select * into v_pending from public.campaign_budget_requests where campaign_id = c.id and status = 'pending' limit 1;
  if found then
    raise exception 'Ya hay una ampliación de % pendiente de ingreso en esta campaña. Anúlala antes de pedir otra.', public.fmt_eur(v_pending.amount_cents) using hint = 'pending_exists';
  end if;
  v_free := public.org_free_balance(c.org_id);
  if v_free + v_credit >= p_cents then
    update public.campaigns set budget_cents = budget_cents + p_cents where id = c.id;
    insert into public.campaign_budget_requests (campaign_id, org_id, amount_cents, status, note, requested_by, applied_at, applied_by, request_id)
    values (c.id, c.org_id, p_cents, 'applied', nullif(trim(p_note), ''), p_actor, now(), p_actor, p_request_id) returning id into v_id;
    perform public.log_activity(p_actor, 'campaign.budget_extended', 'campaign', c.id::text,
                                jsonb_build_object('cents', p_cents, 'from', c.budget_cents, 'to', c.budget_cents + p_cents, 'request', v_id,
                                                   'credit_used', greatest(p_cents - greatest(v_free, 0), 0)));
    return jsonb_build_object('applied', true, 'request_id', v_id, 'budget_cents', c.budget_cents + p_cents, 'free_cents', v_free - p_cents, 'credit_cents', v_credit);
  end if;
  insert into public.campaign_budget_requests (campaign_id, org_id, amount_cents, note, requested_by, request_id)
  values (c.id, c.org_id, p_cents, nullif(trim(p_note), ''), p_actor, p_request_id) returning id into v_id;
  perform public.log_activity(p_actor, 'campaign.budget_requested', 'campaign', c.id::text,
                              jsonb_build_object('cents', p_cents, 'free_cents', v_free, 'credit_cents', v_credit, 'request', v_id));
  return jsonb_build_object('applied', false, 'request_id', v_id, 'budget_cents', c.budget_cents, 'free_cents', v_free, 'credit_cents', v_credit,
                            'missing_cents', p_cents - greatest(v_free + v_credit, 0));
end $$;

-- ---------- Privilegios ----------
-- Solo service_role (política de la 20261104190000).
do $$
declare f regprocedure;
begin
  foreach f in array array[
    'public.approve_video(uuid, uuid, text, text)'::regprocedure,
    'public.extend_campaign_budget(uuid, integer, uuid, text, uuid)'::regprocedure]
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
