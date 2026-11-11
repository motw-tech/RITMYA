-- 11/11/2026
--  1. Enviar el enlace del vídeo no depende del saldo de la organización. Antes, si el artista no tenía saldo en ese
--     momento, el creador veía «No hay saldo suficiente: quedan 0 €…» y no podía enviar su vídeo. Ahora el vídeo se
--     acepta y se paga al verificar la publicación; si entonces no hay saldo, queda «pendiente de pago» (como ya hacía
--     la verificación) y se avisa al artista. El tope de la bolsa de la campaña sigue igual.
--     Igual que approve_video en 20261107120000_reunion_0711.sql salvo esa comprobación y «Ritmya» en los mensajes.
--  2. Una propuesta no puede superar lo que queda libre en la campaña (además del máximo por vídeo, 20261111120000).
--  3. «Viralizamos» → «Ritmya» en los mensajes de las funciones creadas después del cambio de nombre (como 20261105190600).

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
  v_prize bigint;
begin
  -- 'auto': el creador pega el enlace de su vídeo y se acepta solo (reunión del 07/11/2026: sin borradores).
  if p_by not in ('org', 'admin', 'auto') then raise exception 'Actor no válido.'; end if;
  select * into v from public.campaign_videos where id = p_video;
  if not found then raise exception 'Vídeo no encontrado.' using hint = 'not_found'; end if;
  -- Orden de bloqueo: organización → campaña → vídeo (igual que las demás funciones de dinero de la organización).
  select * into o from public.organizations where id = (select org_id from public.campaigns where id = v.campaign_id) for update;
  select * into c from public.campaigns where id = v.campaign_id for update;
  select * into v from public.campaign_videos where id = p_video for update;
  -- «Gestionad las aprobaciones por mí»: los vídeos los decide Ritmya, no la organización.
  if p_by = 'org' and c.review_mode = 'ritmya' then
    raise exception 'En esta campaña Ritmya gestiona las aprobaciones: los vídeos los decide Ritmya.' using hint = 'ritmya_reviews';
  end if;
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
    v_prize := public.campaign_prize_reserved(c.id);
    if v_prize > 0 then
      raise exception 'No queda bolsa suficiente: quedan % libres (hay % reservados para los premios del ranking y % en vídeos por publicar o bonus) y este vídeo cuesta %. Amplía la bolsa desde la cabecera de la campaña o rechaza el vídeo.',
        public.fmt_eur(greatest(c.budget_cents - v_spent - v_committed, 0)), public.fmt_eur(v_prize), public.fmt_eur(v_committed - v_prize), public.fmt_eur(v_price)
        using hint = 'budget_exceeded';
    end if;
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
  -- El creador que pega su enlace (p_by = 'auto') no depende del saldo de la organización en ese momento (11/11/2026):
  -- el vídeo se acepta y, si al verificar la publicación no hay saldo, queda «pendiente de pago» y se avisa al artista.
  if p_by <> 'auto' and v_balance + o.credit_limit_cents - v_unpaid - v_price < 0 then
    if v_unpaid > 0 then
      raise exception 'No hay saldo suficiente: quedan % y ya hay % comprometidos en vídeos aprobados que se pagan al publicarse; este vídeo cuesta %. Añade saldo o habla con Ritmya.',
        public.fmt_eur(v_balance), public.fmt_eur(v_unpaid), public.fmt_eur(v_price) using hint = 'insufficient_balance';
    end if;
    raise exception 'No hay saldo suficiente: quedan % y este vídeo cuesta %. Añade saldo o habla con Ritmya.',
      public.fmt_eur(v_balance), public.fmt_eur(v_price) using hint = 'insufficient_balance';
  end if;

  -- Bonus posible (solo campañas del sistema anterior, sin bolsa de premios): se reserva en la bolsa (tope:
  -- bonus_pool_pct % de la bolsa). Nunca bloquea la aprobación.
  if c.prize_pool_pct is null and a.bonus_target_views is not null and coalesce(a.bonus_cents, 0) > 0 then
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

create or replace function public.campaign_applications_max_price()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_max integer; v_cpm numeric; v_budget bigint; v_free bigint; v_creator integer;
begin
  if new.status <> 'requested' then return new; end if;
  if tg_op = 'UPDATE' and old.proposed_cents is not distinct from new.proposed_cents and old.status is not distinct from new.status then
    return new;
  end if;
  select suggested_max_cents, cpm_eur, budget_cents into v_max, v_cpm, v_budget from public.campaigns where id = new.campaign_id;
  v_creator := public.creator_share_cents(new.proposed_cents, coalesce(new.markup_pct, 0));
  if v_cpm is null and v_max is not null and v_creator > v_max then
    raise exception 'Esta campaña paga como mucho % por vídeo: propón ese importe o menos.', public.fmt_eur(v_max)
      using hint = 'above_campaign_max';
  end if;
  -- Lo que queda libre en la campaña (bolsa menos lo gastado y comprometido): no se puede ofrecer más que eso.
  if v_budget is not null then
    v_free := public.campaign_free_cents(new.campaign_id);
    if v_free < 100 then
      raise exception 'Esta campaña ya no tiene presupuesto libre para más vídeos.' using hint = 'no_free_budget';
    end if;
    if new.proposed_cents > v_free then
      raise exception 'En esta campaña quedan % libres: propón ese importe o menos.', public.fmt_eur(v_free) using hint = 'above_free_budget';
    end if;
  end if;
  return new;
end $$;
-- El disparador, por si no se pegó maximo-por-video.sql en producción (idempotente).
drop trigger if exists campaign_applications_max_price on public.campaign_applications;
create trigger campaign_applications_max_price before insert or update of proposed_cents, status on public.campaign_applications
  for each row execute function public.campaign_applications_max_price();
revoke execute on function public.campaign_applications_max_price() from public, anon, authenticated;
grant execute on function public.campaign_applications_max_price() to service_role;

-- ---------- 3. «Ritmya» en los mensajes de todas las funciones ----------
do $$
declare f record;
begin
  for f in
    select p.oid
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'private')
      and p.prokind = 'f'
      and p.prosrc like '%Viralizamos%'
      and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
  loop
    execute replace(pg_get_functiondef(f.oid), 'Viralizamos', 'Ritmya');
  end loop;
end $$;
