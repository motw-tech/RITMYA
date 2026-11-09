-- Tipo de campaña, modos de selección y de revisión y servicios de Ritmya con cuota fija (reunión de socios del
-- 06/11/2026):
--  · campaigns.content_type: trend de fotos, trend de baile, lipsync u otro.
--  · campaigns.selection_mode: 'artist' (el equipo del artista acepta o rechaza propuestas, como hasta ahora) o
--    'ritmya' («Elegid los creadores por mí»: decide Ritmya). La organización no puede aceptar propuestas
--    (accept_application con p_by = 'org'); contraofertas y rechazos los bloquea el servidor (decideApplication).
--  · campaigns.review_mode: 'artist' o 'ritmya' («Gestionad las aprobaciones por mí»): la organización no aprueba,
--    rechaza ni pide cambios en los vídeos (approve_video y decide_video con p_by = 'org').
--  · campaigns.trend_by_ritmya: «Creadme el trend» (el brief lo escribe Ritmya antes de publicarla).
--  · Servicios con cuota fija (se SUMAN a la bolsa, no salen de ella): la cuota se fija al enviar la campaña
--    (service_fee_cents y su desglose service_fees) y se cobra al saldo de la organización cuando Ritmya la publica
--    (trigger campaigns_charge_service_fee → charge_campaign_service_fee), como movimiento 'service_fee' de la
--    organización con la campaña y sin consumir bolsa (budget_used_cents null). Una sola vez por campaña. Si ni con el
--    crédito permitido hay saldo, la publicación falla con un mensaje claro.
--  · Precios en config 'services' (Admin → Parámetros).
--  · Conciliación (reconciliation_report): ningún control cuenta los tipos de movimiento de la organización; la
--    cuota no consume bolsa (campaign_spent suma budget_used_cents, null aquí) y no puede dejar el saldo por debajo
--    del crédito (org_negative), así que no hace falta cambiarla.

-- ---------- 1. Columnas de la campaña ----------
alter table public.campaigns
  add column if not exists content_type text not null default 'other',
  add column if not exists selection_mode text not null default 'artist',
  add column if not exists review_mode text not null default 'artist',
  add column if not exists trend_by_ritmya boolean not null default false,
  add column if not exists service_fee_cents int not null default 0,
  add column if not exists service_fees jsonb not null default '{}'::jsonb;

alter table public.campaigns drop constraint if exists campaigns_content_type;
alter table public.campaigns add constraint campaigns_content_type check (content_type in ('photo_trend', 'dance_trend', 'lipsync', 'other'));
alter table public.campaigns drop constraint if exists campaigns_selection_mode;
alter table public.campaigns add constraint campaigns_selection_mode check (selection_mode in ('artist', 'ritmya'));
alter table public.campaigns drop constraint if exists campaigns_review_mode;
alter table public.campaigns add constraint campaigns_review_mode check (review_mode in ('artist', 'ritmya'));
alter table public.campaigns drop constraint if exists campaigns_service_fee;
alter table public.campaigns add constraint campaigns_service_fee check (service_fee_cents >= 0 and jsonb_typeof(service_fees) = 'object');

comment on column public.campaigns.content_type is 'Tipo de campaña: photo_trend (trend de fotos), dance_trend (trend de baile), lipsync u other.';
comment on column public.campaigns.selection_mode is 'Quién decide las propuestas de los creadores: artist (la organización) o ritmya («Elegid los creadores por mí»).';
comment on column public.campaigns.review_mode is 'Quién aprueba o rechaza los vídeos: artist (la organización) o ritmya («Gestionad las aprobaciones por mí»).';
comment on column public.campaigns.trend_by_ritmya is '«Creadme el trend»: Ritmya diseña el trend y escribe el brief.';
comment on column public.campaigns.service_fee_cents is 'Cuota fija de los servicios contratados, fijada al enviar la campaña. Se cobra al saldo de la organización al publicarla (movimiento service_fee).';
comment on column public.campaigns.service_fees is 'Desglose de service_fee_cents por servicio, en céntimos: {"select": …, "trend": …, "review": …}.';

-- ---------- 2. Precios de los servicios (Admin → Parámetros) ----------
insert into public.config (key, value, description) values
  ('services', '{"select_fee_per_1000": 100, "select_fee_min": 100, "trend_fee": 100, "review_fee": 100}'::jsonb,
   'Servicios de Ritmya con cuota fija: elegir creadores (€ por cada 1.000 € de bolsa, con mínimo), crear el trend y gestionar las aprobaciones')
on conflict (key) do nothing;

-- ---------- 3. Movimiento 'service_fee' de la organización ----------
alter table public.org_transactions drop constraint if exists org_transactions_kind_check;
alter table public.org_transactions add constraint org_transactions_kind_check
  check (kind in ('deposit', 'fee', 'charge', 'refund', 'adjustment', 'service_fee'));
alter table public.org_transactions drop constraint if exists org_tx_sign;
alter table public.org_transactions add constraint org_tx_sign check
  ((kind = 'deposit' and amount_cents > 0) or (kind in ('fee', 'charge', 'refund', 'service_fee') and amount_cents < 0) or (kind = 'adjustment' and amount_cents <> 0)) not valid;
do $$
begin
  alter table public.org_transactions validate constraint org_tx_sign;
exception when others then
  raise warning 'No se ha podido validar org_transactions.org_tx_sign: % (limpia los datos y ejecuta: alter table public.org_transactions validate constraint org_tx_sign;)', sqlerrm;
end $$;
-- Una sola cuota por campaña (además de la comprobación de charge_campaign_service_fee).
create unique index if not exists org_tx_service_fee_once on public.org_transactions (campaign_id) where kind = 'service_fee';

-- Cobra la cuota de los servicios contratados de una campaña (idempotente: si ya está cobrada o no hay cuota,
-- devuelve null). Con la organización bloqueada; el saldo puede quedar en negativo solo dentro de su crédito.
create or replace function public.charge_campaign_service_fee(p_campaign uuid, p_actor uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare c public.campaigns; o public.organizations; v_balance bigint; v_id uuid; v_what text; v_net bigint;
begin
  select * into c from public.campaigns where id = p_campaign;
  if not found then raise exception 'Campaña no encontrada.' using hint = 'not_found'; end if;
  if coalesce(c.service_fee_cents, 0) <= 0 then return null; end if;
  select * into o from public.organizations where id = c.org_id for update;
  if exists (select 1 from public.org_transactions where campaign_id = c.id and kind = 'service_fee') then return null; end if;
  select coalesce(sum(amount_cents), 0) into v_balance from public.org_transactions where org_id = o.id;
  -- La cuota es el precio que ve el artista (en bruto, como todo su panel): del saldo, que va en neto, se descuenta su
  -- equivalente sin el % de servicio de la organización (100 € de cuota al 20 % → 80 € netos, que el artista ve como 100 €).
  v_net := round(c.service_fee_cents * (100 - coalesce(o.service_pct, 0)) / 100.0);
  if v_balance + coalesce(o.credit_limit_cents, 0) - v_net < 0 then
    raise exception 'No se puede publicar «%»: los servicios contratados cuestan % y el saldo de la organización es % (crédito permitido %). Pide a la organización que añada saldo o sube su crédito antes de publicarla.',
      c.name, public.fmt_eur(c.service_fee_cents), public.fmt_eur(v_balance), public.fmt_eur(coalesce(o.credit_limit_cents, 0))
      using hint = 'insufficient_balance';
  end if;
  v_what := concat_ws(', ',
    case when c.service_fees ? 'select' then 'elegir los creadores' end,
    case when c.service_fees ? 'trend' then 'crear el trend' end,
    case when c.service_fees ? 'review' then 'gestionar las aprobaciones' end);
  insert into public.org_transactions (org_id, kind, amount_cents, reason, campaign_id, budget_used_cents, created_by)
  values (o.id, 'service_fee', -v_net,
          'Servicios contratados en «' || c.name || '»' || case when v_what <> '' then ': ' || v_what else '' end,
          c.id, null, p_actor)
  returning id into v_id;
  perform public.log_activity(p_actor, 'campaign.service_fee_charged', 'campaign', c.id::text,
                              jsonb_build_object('tx', v_id, 'cents', c.service_fee_cents, 'net_cents', v_net, 'fees', c.service_fees, 'balance_before', v_balance));
  return jsonb_build_object('tx_id', v_id, 'amount_cents', c.service_fee_cents, 'net_cents', v_net, 'balance_cents', v_balance - v_net);
end $$;

-- Al publicarse (de borrador, en revisión o esperando aprobación a aprobada o en marcha) se cobra la cuota. Si no
-- hay saldo ni crédito, el error deshace la publicación. Quién publica no llega al trigger (service role): el
-- movimiento queda sin created_by y la acción del admin lo registra en su auditoría.
create or replace function public.campaigns_charge_service_fee()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status in ('approved', 'active') and old.status in ('draft', 'pending_review', 'pending_approval')
     and coalesce(new.service_fee_cents, 0) > 0 then
    perform public.charge_campaign_service_fee(new.id, auth.uid());
  end if;
  return null;
end $$;
drop trigger if exists campaigns_charge_service_fee on public.campaigns;
create trigger campaigns_charge_service_fee after update of status on public.campaigns
  for each row execute function public.campaigns_charge_service_fee();

-- ---------- 4. Resumen de dinero de la organización: con los servicios contratados ----------
-- Igual que en la 20261105140200_dinero_estados, más services_cents.
create or replace function public.org_money_summary(p_org uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  if not (public.is_service() or public.is_admin() or public.is_org_member(p_org)) then
    raise exception 'Sin permiso.' using errcode = '42501';
  end if;
  select jsonb_build_object(
    'balance_cents', coalesce(sum(t.amount_cents), 0),
    'deposits_cents', coalesce(sum(t.amount_cents) filter (where coalesce(o.kind, t.kind) = 'deposit'), 0),
    'fees_cents', coalesce(-sum(t.amount_cents) filter (where coalesce(o.kind, t.kind) = 'fee'), 0),
    'charges_cents', coalesce(-sum(t.amount_cents) filter (where coalesce(o.kind, t.kind) = 'charge'), 0),
    'refunds_cents', coalesce(-sum(t.amount_cents) filter (where coalesce(o.kind, t.kind) = 'refund'), 0),
    'adjustments_cents', coalesce(sum(t.amount_cents) filter (where coalesce(o.kind, t.kind) = 'adjustment'), 0),
    'services_cents', coalesce(-sum(t.amount_cents) filter (where coalesce(o.kind, t.kind) = 'service_fee'), 0),
    'movements', count(*),
    'credit_limit_cents', (select credit_limit_cents from public.organizations where id = p_org)
  ) into r
  from public.org_transactions t
  left join public.org_transactions o on o.id = t.reversal_of
  where t.org_id = p_org;
  return r;
end $$;

-- ---------- 5. Campañas para el creador: sin la cuota de servicios de la organización ----------
-- Igual que en la 20261105140100_velocidad, quitando también service_fee_cents y service_fees.
create or replace function public.creator_campaigns(p_id uuid default null)
returns setof public.campaigns language sql stable security definer set search_path = public as $$
  select (jsonb_populate_record(null::public.campaigns,
            to_jsonb(c) - 'org_note' - 'org_decided_by' - 'created_by' - 'review_note' - 'submitted_by' - 'closed_reason'
                        - 'service_fee_cents' - 'service_fees')).*
  from public.campaigns c
  where (p_id is null or c.id = p_id)
    and (((select public.my_role()) = 'creator'
          and exists (select 1 from public.creators cr where cr.user_id = (select auth.uid()) and cr.review_status <> 'incomplete')
          and (c.status in ('approved', 'active')
               or (c.status not in ('draft', 'pending_review', 'pending_approval')
                   and exists (select 1 from public.campaign_applications a where a.campaign_id = c.id and a.creator_id = (select auth.uid())))))
         or ((select public.is_admin()) and c.status not in ('draft', 'pending_review', 'pending_approval')));
$$;

-- ---------- 6. La organización no decide lo que en la campaña decide Ritmya ----------
-- Las tres funciones, igual que en su última versión (accept_application y decide_video de la
-- 20261105110200_ciclo_campanas, approve_video de la 20261105190400_bolsa_ranking), más la comprobación del modo
-- (hint ritmya_selects / ritmya_reviews) con la campaña ya leída. Ritmya (p_by = 'admin') y el creador que acepta una
-- contraoferta de Ritmya (p_by = 'creator', accept_counter) no cambian.

create or replace function public.accept_application(p_app uuid, p_actor uuid, p_by text, p_expected_cents int default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  a public.campaign_applications; c public.campaigns; v_price int; v_count int; v_deadline timestamptz; v_activated boolean := false;
  v_free bigint; v_end timestamptz; v_capped boolean := false;
begin
  if p_by not in ('org', 'admin', 'creator') then raise exception 'Actor no válido.'; end if;
  select * into a from public.campaign_applications where id = p_app;
  if not found then raise exception 'Propuesta no encontrada.' using hint = 'not_found'; end if;
  -- Orden de bloqueo: campaña y después propuesta (igual en todas las funciones de propuestas).
  select * into c from public.campaigns where id = a.campaign_id for update;
  select * into a from public.campaign_applications where id = p_app for update;
  -- «Elegid los creadores por mí»: las propuestas las decide Ritmya, no la organización.
  if p_by = 'org' and c.selection_mode = 'ritmya' then
    raise exception 'En esta campaña Ritmya elige los creadores: las propuestas las decide Ritmya.' using hint = 'ritmya_selects';
  end if;
  if p_by = 'creator' then
    if a.creator_id <> p_actor then raise exception 'Propuesta no encontrada.' using hint = 'not_found'; end if;
    if a.status <> 'countered' or a.counter_cents is null then raise exception 'No hay contraoferta que aceptar.' using hint = 'no_counter'; end if;
    v_price := a.counter_cents;
  else
    if a.status = 'accepted' then raise exception 'Ya está dentro.' using hint = 'already_in'; end if;
    if a.status = 'countered' then
      raise exception 'Esperando la respuesta del creador a tu contraoferta: solo él puede aceptarla.' using hint = 'awaiting_creator';
    end if;
    if a.status <> 'requested' then
      raise exception 'Esta propuesta está cerrada (baja, retirada o rechazada). El creador tendría que volver a proponer.' using hint = 'closed';
    end if;
    v_price := a.proposed_cents;
  end if;
  if p_expected_cents is not null and v_price is distinct from p_expected_cents then
    raise exception 'La propuesta ha cambiado (ahora son %). Recarga la página.', public.fmt_eur(v_price) using hint = 'changed';
  end if;
  if v_price is null or v_price <= 0 then raise exception 'No hay precio que aceptar.' using hint = 'no_price'; end if;
  if c.status not in ('approved', 'active') then raise exception 'La campaña no admite creadores ahora mismo.' using hint = 'campaign_closed'; end if;
  if c.max_creators is not null then
    select count(*) into v_count from public.campaign_applications where campaign_id = c.id and status = 'accepted';
    if v_count >= c.max_creators then
      raise exception 'La campaña ya tiene % creadores (el máximo).', c.max_creators using hint = 'max_creators';
    end if;
  end if;
  if c.end_date is not null and c.end_date < (now() at time zone 'Europe/Madrid')::date then
    raise exception 'La campaña terminó el %: ya no entran creadores.', to_char(c.end_date, 'DD/MM/YYYY') using hint = 'campaign_ended';
  end if;
  if exists (select 1 from public.organizations where id = c.org_id and status = 'paused') then
    if p_by = 'creator' then
      raise exception 'La organización de esta campaña está en pausa: de momento no se pueden aceptar contraofertas.' using hint = 'org_paused';
    end if;
    raise exception 'La organización está en pausa: ahora mismo no se pueden aceptar creadores. Habla con Viralizamos.' using hint = 'org_paused';
  end if;
  if c.budget_cents is not null then
    v_free := public.campaign_free_cents(c.id);
    if v_free < v_price then
      if p_by = 'creator' then
        raise exception 'En la bolsa de esta campaña ya no cabe un vídeo a %. Escribe a la organización o propón otro precio.', public.fmt_eur(v_price) using hint = 'sin_bolsa';
      end if;
      raise exception 'No cabe en la bolsa libre: quedan % y pide % por vídeo. Amplía la bolsa o haz una contraoferta más baja.',
        public.fmt_eur(greatest(v_free, 0)), public.fmt_eur(v_price) using hint = 'sin_bolsa';
    end if;
  end if;
  if p_by = 'creator' then
    perform public.assert_creator_active(a.creator_id);
  elsif not exists (select 1 from public.creators cr join public.profiles p on p.id = cr.user_id
                     where cr.user_id = a.creator_id and cr.review_status = 'approved' and p.status <> 'suspended') then
    raise exception 'Este creador no puede entrar ahora: su perfil está suspendido o pendiente de revisión.' using hint = 'creator_inactive';
  end if;
  if not public.creator_has_linked(a.creator_id, a.platform) then
    if p_by = 'creator' then
      raise exception 'Primero vincula tu cuenta de % en Cuentas vinculadas.', public.platform_label(a.platform) using hint = 'not_linked';
    end if;
    raise exception 'Este creador ya no tiene vinculada su cuenta de %: no se puede aceptar hasta que la vuelva a vincular.', public.platform_label(a.platform)
      using hint = 'not_linked';
  end if;
  v_deadline := now() + make_interval(days => c.delivery_days);
  if c.end_date is not null then
    v_end := ((c.end_date + 1)::timestamp at time zone 'Europe/Madrid');
    if v_end < v_deadline then
      v_deadline := v_end;
      v_capped := true;
    end if;
  end if;
  update public.campaign_applications
    set status = 'accepted', agreed_cents = v_price, decided_by = p_actor, decided_at = now(), deadline_at = v_deadline
    where id = a.id;
  if c.status = 'approved' then
    update public.campaigns set status = 'active' where id = c.id;
    v_activated := true;
  end if;
  perform public.log_activity(p_actor, case when p_by = 'creator' then 'application.counter_accepted' else 'application.accepted_by_' || p_by end,
                              'campaign', c.id::text, jsonb_build_object('application', a.id, 'price', v_price, 'deadline_capped', v_capped));
  return jsonb_build_object('price_cents', v_price, 'deadline_at', v_deadline, 'deadline_capped', v_capped, 'campaign_activated', v_activated,
                            'creator_id', a.creator_id, 'campaign_id', c.id, 'org_id', c.org_id, 'delivery_days', c.delivery_days);
end $$;

create or replace function public.decide_video(p_video uuid, p_actor uuid, p_by text, p_status text, p_comment text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v public.campaign_videos; c public.campaigns;
begin
  if p_status not in ('changes_requested', 'rejected') then raise exception 'Estado no válido.'; end if;
  select * into v from public.campaign_videos where id = p_video for update;
  if not found then raise exception 'Vídeo no encontrado.' using hint = 'not_found'; end if;
  -- «Gestionad las aprobaciones por mí»: los vídeos los decide Ritmya, no la organización.
  if p_by = 'org' and exists (select 1 from public.campaigns where id = v.campaign_id and review_mode = 'ritmya') then
    raise exception 'En esta campaña Ritmya gestiona las aprobaciones: los vídeos los decide Ritmya.' using hint = 'ritmya_reviews';
  end if;
  if v.status = 'approved' then raise exception 'Este vídeo ya está aprobado y pagado.' using hint = 'already_approved'; end if;
  if v.status not in ('submitted', 'changes_requested') then raise exception 'Este vídeo ya no está pendiente de revisión.' using hint = 'not_reviewable'; end if;
  if p_status = 'changes_requested' then
    select * into c from public.campaigns where id = v.campaign_id;
    if c.status in ('finished', 'cancelled') or (c.end_date is not null and c.end_date < (now() at time zone 'Europe/Madrid')::date) then
      raise exception 'La campaña ya no admite subidas: el creador no podría enviar otra versión. Aprueba o rechaza el vídeo.' using hint = 'no_resubmit';
    end if;
  end if;
  update public.campaign_videos set status = p_status, org_comment = nullif(trim(p_comment), ''), decided_by = p_actor, decided_at = now() where id = v.id;
  perform public.log_activity(p_actor, 'video.' || p_status || '_by_' || p_by, 'campaign', v.campaign_id::text, jsonb_build_object('video', v.id, 'comment', p_comment));
  return jsonb_build_object('creator_id', v.creator_id, 'campaign_id', v.campaign_id);
end $$;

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
  if p_by not in ('org', 'admin') then raise exception 'Actor no válido.'; end if;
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

-- ---------- Privilegios ----------
do $$
declare f regprocedure;
begin
  foreach f in array array[
    'public.charge_campaign_service_fee(uuid, uuid)'::regprocedure,
    'public.campaigns_charge_service_fee()'::regprocedure]
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
