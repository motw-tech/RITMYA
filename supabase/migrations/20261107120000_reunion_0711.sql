-- Reunión del 07/11/2026:
--  1. Bolsa de premios: 5 % de la bolsa neta (1.º 2,5 %, 2.º 1,5 %, 3.º 1 %). También en las campañas aún sin repartir.
--  2. Sin borradores de vídeo: el creador aceptado publica en su red y pega el enlace (submit_video_link); el vídeo se
--     da por aceptado al momento y se paga al verificar la publicación (campaigns.pay_on = 'publication').
--  3. Cuentas de artista en revisión: organizations.review_status. Hasta que Ritmya la acepta, la organización entra y lo
--     ve todo, pero no puede enviar campañas.
--  4. Todas las campañas duran un mes: al publicarse empiezan (como pronto) ese día y terminan un mes después.

-- ---------- 1. Bolsa de premios del 5 % ----------
update public.config
   set value = value || '{"prize_pool_pct": 5, "prize_first_pct": 2.5, "prize_second_pct": 1.5, "prize_third_pct": 1}'::jsonb
 where key = 'commissions';
update public.campaigns set prize_pool_pct = 5, prize_split = '{2.5,1.5,1}'
 where prize_pool_pct is not null and prizes_settled_at is null and status <> 'cancelled';

-- ---------- 2. Vídeos sin borrador ----------
update public.config set value = value || '{"pay_on": "publication"}'::jsonb where key = 'campaigns';

-- Igual que en la 20261107100000_tipo_modo_servicios, más el actor 'auto'.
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
  if v_balance + o.credit_limit_cents - v_unpaid - v_price < 0 then
    if v_unpaid > 0 then
      raise exception 'No hay saldo suficiente: quedan % y ya hay % comprometidos en vídeos aprobados que se pagan al publicarse; este vídeo cuesta %. Añade saldo o habla con Viralizamos.',
        public.fmt_eur(v_balance), public.fmt_eur(v_unpaid), public.fmt_eur(v_price) using hint = 'insufficient_balance';
    end if;
    raise exception 'No hay saldo suficiente: quedan % y este vídeo cuesta %. Añade saldo o habla con Viralizamos.',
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


-- El creador aceptado pega el enlace de su vídeo publicado: se crea el vídeo, se acepta al momento (al precio pactado,
-- con las mismas comprobaciones de bolsa y saldo que una aprobación) y queda la publicación pendiente de verificar,
-- con las comprobaciones de red, cuenta y enlace repetido de submit_publication. Todo o nada.
create or replace function public.submit_video_link(p_creator uuid, p_campaign uuid, p_url text, p_platform public.platform,
                                                    p_external_id text, p_video_key text default null, p_handle text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare a public.campaign_applications; c public.campaigns; v_count int; v_id uuid; v_pub jsonb;
begin
  perform public.assert_creator_active(p_creator);
  perform 1 from public.organizations where id = (select org_id from public.campaigns where id = p_campaign) for update;
  select * into c from public.campaigns where id = p_campaign for update;
  if not found or c.status not in ('approved', 'active') then raise exception 'La campaña no está en marcha.' using hint = 'campaign_closed'; end if;
  if c.end_date is not null and c.end_date < (now() at time zone 'Europe/Madrid')::date then
    raise exception 'La campaña terminó el %.', to_char(c.end_date, 'DD/MM/YYYY') using hint = 'campaign_ended';
  end if;
  if exists (select 1 from public.organizations where id = c.org_id and status = 'paused') then
    raise exception 'La organización de esta campaña está en pausa: de momento no se pueden enviar vídeos.' using hint = 'org_paused';
  end if;
  select * into a from public.campaign_applications where campaign_id = p_campaign and creator_id = p_creator for update;
  if not found or a.status <> 'accepted' or a.agreed_cents is null then
    raise exception 'Solo puedes enviar vídeos a campañas en las que estás dentro.' using hint = 'not_accepted';
  end if;
  if c.max_videos_per_creator is not null then
    select count(*) into v_count from public.campaign_videos
      where campaign_id = p_campaign and creator_id = p_creator and status in ('submitted', 'changes_requested', 'approved');
    if v_count >= c.max_videos_per_creator then
      raise exception 'Ya tienes % vídeo(s) en esta campaña, el máximo por creador.', c.max_videos_per_creator using hint = 'max_videos';
    end if;
  end if;
  insert into public.campaign_videos (campaign_id, creator_id, application_id, price_cents, creator_pct, platform_pct)
  values (p_campaign, p_creator, a.id, a.agreed_cents, 0, 0)
  returning id into v_id;
  perform public.log_activity(p_creator, 'video.submitted', 'campaign', p_campaign::text, jsonb_build_object('video', v_id, 'link', true));
  -- Sin actor: es una aceptación automática, no una decisión de la organización (no pasa por su permiso de vídeos).
  perform public.approve_video(v_id, null, 'auto', null);
  v_pub := public.submit_publication(p_creator, v_id, p_url, p_platform, p_external_id, p_video_key, p_handle);
  return v_pub || jsonb_build_object('video_id', v_id);
end $$;
revoke all on function public.submit_video_link(uuid, uuid, text, public.platform, text, text, text) from public, anon, authenticated;
grant execute on function public.submit_video_link(uuid, uuid, text, public.platform, text, text, text) to service_role;

-- ---------- 3. Cuentas de artista en revisión ----------
-- Las que ya existen (creadas por el admin) quedan aceptadas; las que nacen del registro público llegan como 'pending'.
alter table public.organizations add column if not exists review_status text not null default 'approved'
  check (review_status in ('pending', 'approved', 'rejected'));
alter table public.organizations add column if not exists reviewed_at timestamptz;
alter table public.organizations add column if not exists reviewed_by uuid references auth.users (id) on delete set null;

create or replace function public.campaigns_org_reviewed()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'pending_review' and (tg_op = 'INSERT' or old.status is distinct from 'pending_review')
     and exists (select 1 from public.organizations where id = new.org_id and review_status <> 'approved') then
    raise exception 'Vuestra cuenta está pendiente de revisión: podréis enviar campañas en cuanto Ritmya la acepte.' using hint = 'org_not_reviewed';
  end if;
  return new;
end $$;
drop trigger if exists campaigns_org_reviewed on public.campaigns;
create trigger campaigns_org_reviewed before insert or update of status on public.campaigns
  for each row execute function public.campaigns_org_reviewed();

-- ---------- 4. Campañas de un mes ----------
-- Antes de publicarse, el fin se calcula a partir del inicio elegido (si lo hay). Al publicarse empieza, como pronto,
-- ese mismo día y termina un mes después (el día anterior al mismo día del mes siguiente).
create or replace function public.campaigns_one_month()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_today date := (now() at time zone 'Europe/Madrid')::date;
begin
  if new.status in ('draft', 'pending_review', 'pending_approval') then
    new.end_date := case when new.start_date is null then null else (new.start_date + interval '1 month' - interval '1 day')::date end;
  elsif new.status = 'approved' and (tg_op = 'INSERT' or old.status in ('draft', 'pending_review', 'pending_approval')) then
    new.start_date := greatest(coalesce(new.start_date, v_today), v_today);
    new.end_date := (new.start_date + interval '1 month' - interval '1 day')::date;
  end if;
  return new;
end $$;
drop trigger if exists campaigns_one_month on public.campaigns;
create trigger campaigns_one_month before insert or update of status, start_date on public.campaigns
  for each row execute function public.campaigns_one_month();

-- Sin borrador, un vídeo nace sin archivo (submit_video_link): el trigger ya no exige el archivo (lo sigue exigiendo
-- submit_video para los borradores que aún se suban por la vía anterior). El enlace sigue llegando solo por
-- submit_publication.
create or replace function public.campaign_videos_require_draft()
returns trigger language plpgsql set search_path = public as $$
begin
  new.video_url := null;
  return new;
end $$;
