-- =====================================================================
-- Repaso de punta a punta · dinero y estados.
--
--  1. Cobro de un creador dado de baja: admin_request_payout() crea el cobro en su nombre (request_payout, mismas
--     reglas: datos de cobro, un solo cobro abierto, todo el disponible) con el admin como actor. Solo para cuentas
--     dadas de baja (las demás lo piden desde su panel). Pagarlo sigue el flujo normal (permiso y doble aprobación).
--  2. Baja con vídeos sin pagar: lo que no está pagado al darse de baja no se paga. release_creator_commitments libera
--     todos los aprobados sin pagar (también con el enlace en revisión, verificados esperando saldo o retirados), y
--     pay_video no paga a una cuenta dada de baja (si llega uno, se libera igual: sin cargo a la organización y fuera
--     de lo comprometido). create_referral_commission no da comisión a un padrino dado de baja.
--  3. Autorreferidos: create_referral_commission no genera comisión si el invitado y el padrino comparten IBAN o
--     NIF (normalizados: sin espacios, guiones ni puntos y en mayúsculas). Queda apuntado en Actividad.
--  4. Caducidad de aprobados sin publicar: un vídeo retirado ('removed') se publicó y verificó: la tarea diaria ya no
--     lo libera (release_approved_video con 'system' y expire_unpublished_approvals, que también usa la versión
--     *_queued). Las campañas pausadas no caducan sus aprobados.
--  5. Pausa: al reanudar, el plazo de publicación de los aprobados sin publicar se alarga lo que duró la pausa (igual
--     que el plazo del borrador de los aceptados).
--  6. Cola de avisos de la tarea «plazos»: claim_cron_notices() reclama las filas (for update skip locked, claimed_at)
--     antes de enviarlas; un reclamo caduca a los 10 minutos (pasada cortada). Dos pasadas a la vez no envían ni dan
--     por hecho el mismo aviso.
--  7. org_money_summary: cada anulación (reversal_of) suma en el tipo del movimiento que anula (un ingreso anulado
--     resta de ingresos, no de ajustes). Mismas claves de salida.
--  8. «Fuera de plazo» solo en campañas aprobadas o en marcha: en pausa el plazo no corre (application_overdue,
--     admin_overdue_applications y admin_counts.overdue).
-- Idempotente (create or replace / if not exists). Funciones SECURITY DEFINER con search_path fijo, solo service_role.
-- =====================================================================

-- ---------- 7. Desglose del saldo de la organización ----------
-- Igual que en la 20261104090200, salvo que cada anulación cuenta en el tipo del movimiento original.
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
    'movements', count(*),
    'credit_limit_cents', (select credit_limit_cents from public.organizations where id = p_org)
  ) into r
  from public.org_transactions t
  left join public.org_transactions o on o.id = t.reversal_of
  where t.org_id = p_org;
  return r;
end $$;

-- ---------- 2. Pago de un vídeo: no a cuentas dadas de baja ----------
-- Igual que en la 20261104180000, salvo que si la cuenta del creador está dada de baja no paga: el vídeo se libera
-- como en la baja (rechazado con el motivo, sin pago pendiente, bonus anulado), no se carga nada a la organización y
-- devuelve null (los llamadores lo tratan como «sin pagar»). Así lo que la baja no llegó a liberar (una verificación
-- en curso) tampoco se paga después.
create or replace function public.pay_video(p_video uuid, p_actor uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v public.campaign_videos; c public.campaigns; o public.organizations; v_balance bigint; v_name text; v_earning uuid; v_ref jsonb;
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
  insert into public.earnings (creator_id, kind, campaign_name, campaign_id, sound, description, amount_cents, status, available_at, video_id, created_by)
  values (v.creator_id, 'video', c.name, c.id,
          case when c.song_title is not null then trim(coalesce(c.artist_name, '') || ' – ' || c.song_title) end,
          'Vídeo aprobado · ' || public.fmt_eur(v.price_cents), v.price_cents, 'available', now(), v.id, p_actor)
  returning id into v_earning;
  insert into public.org_transactions (org_id, kind, amount_cents, reason, campaign_id, video_id, earning_id, budget_used_cents, created_by)
  values (o.id, 'charge', -v.price_cents, 'Vídeo aprobado de ' || coalesce(v_name, 'creador'), c.id, v.id, v_earning, v.price_cents, p_actor);
  update public.campaign_videos set earning_id = v_earning where id = v.id;
  v_ref := public.create_referral_commission(v_earning, p_actor);
  return jsonb_build_object('earning_id', v_earning, 'price_cents', v.price_cents, 'referral', v_ref, 'org_id', o.id);
end $$;

-- ---------- 2. Baja del creador: libera todo lo aprobado sin pagar ----------
-- Igual que en la 20261105110200, pero libera todos los aprobados sin pagar (también con el enlace en revisión,
-- verificados esperando saldo o retirados): con la baja ya no se pagan (pay_video). Los que tenían la publicación
-- comprobada conservan su estado de publicación (queda el rastro); los demás lo pierden como antes.
create or replace function public.release_creator_commitments(p_creator uuid, p_actor uuid, p_reason text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r record; v_n int := 0; v_cents bigint := 0;
begin
  for r in
    select v.id, v.campaign_id, c.org_id from public.campaign_videos v join public.campaigns c on c.id = v.campaign_id
    where v.creator_id = p_creator and v.status = 'approved' and v.earning_id is null
    order by c.org_id, v.campaign_id, v.id
  loop
    -- Orden de bloqueo: organización → campaña → vídeo.
    perform 1 from public.organizations where id = r.org_id for update;
    perform 1 from public.campaigns where id = r.campaign_id for update;
    update public.campaign_videos
      set status = 'rejected', org_comment = coalesce(nullif(trim(p_reason), ''), 'El creador dio de baja su cuenta antes de cobrar el vídeo.'),
          publication_status = case when coalesce(publication_status, 'pending') in ('pending', 'failed', 'submitted') then null else publication_status end,
          publish_deadline_at = null, payment_pending_at = null, payment_retry_at = null,
          bonus_status = case when bonus_status in ('reserved', 'pending') then 'void' else bonus_status end,
          bonus_note = case when bonus_status in ('reserved', 'pending') then 'Cuenta dada de baja: sin bonus.' else bonus_note end,
          bonus_evaluated_at = case when bonus_status in ('reserved', 'pending') then now() else bonus_evaluated_at end
      where id = r.id and status = 'approved' and earning_id is null;
    if found then
      v_n := v_n + 1;
      v_cents := v_cents + coalesce((select price_cents from public.campaign_videos where id = r.id), 0);
      perform public.log_activity(p_actor, 'video.released_on_deletion', 'campaign', r.campaign_id::text, jsonb_build_object('video', r.id, 'creator', p_creator));
    end if;
  end loop;
  return jsonb_build_object('released', v_n, 'released_cents', v_cents);
end $$;

-- ---------- 2 + 3. Referidos: padrino dado de baja y autorreferidos ----------
-- Igual que en la 20261105110100, más: sin comisión si el padrino está dado de baja o si invitado y padrino comparten
-- IBAN o NIF (la misma persona con dos cuentas). El autorreferido queda en Actividad.
create or replace function public.create_referral_commission(p_earning uuid, p_actor uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  e public.earnings;
  v_sponsor uuid;
  v_name text;
  v_first boolean;
  v_first_campaign uuid;
  v_first_name text;
  v_pct numeric;
  v_cents int;
  v_id uuid;
  v_fiscal jsonb;
  v_sponsor_fiscal jsonb;
  v_same text;
begin
  select * into e from public.earnings where id = p_earning;
  if not found or e.kind not in ('video', 'bonus') or e.amount_cents <= 0 or e.status = 'cancelled' then return null; end if;
  if e.campaign_id is null and e.cost_bearer = 'viralizamos' then return null; end if;
  select referred_by, display_name, fiscal into v_sponsor, v_name, v_fiscal from public.creators where user_id = e.creator_id;
  if v_sponsor is null then return null; end if;
  if public.creator_deleted(v_sponsor) then return null; end if;
  select fiscal into v_sponsor_fiscal from public.creators where user_id = v_sponsor;
  v_same := case
    when nullif(upper(regexp_replace(coalesce(v_fiscal ->> 'iban', ''), '[\s.-]', '', 'g')), '') =
         upper(regexp_replace(coalesce(v_sponsor_fiscal ->> 'iban', ''), '[\s.-]', '', 'g')) then 'iban'
    when nullif(upper(regexp_replace(coalesce(v_fiscal ->> 'tax_id', ''), '[\s.-]', '', 'g')), '') =
         upper(regexp_replace(coalesce(v_sponsor_fiscal ->> 'tax_id', ''), '[\s.-]', '', 'g')) then 'tax_id'
  end;
  if v_same is not null then
    perform public.log_activity(p_actor, 'referral.self_blocked', 'creator', e.creator_id::text,
                                jsonb_build_object('earning', e.id, 'sponsor', v_sponsor, 'match', v_same));
    return null;
  end if;
  select x.campaign_id, x.campaign_name into v_first_campaign, v_first_name
  from public.earnings x
  where x.creator_id = e.creator_id and x.kind in ('video', 'bonus') and x.status <> 'cancelled'
    and (x.campaign_id is not null or x.campaign_name is not null)
    and not (x.campaign_id is null and x.cost_bearer = 'viralizamos')
  order by x.created_at, (x.id = e.id), x.id
  limit 1;
  v_first := coalesce((e.campaign_id is not null and e.campaign_id = v_first_campaign)
                      or (e.campaign_id is null and v_first_campaign is null and e.campaign_name is not null and e.campaign_name = v_first_name), false);
  v_pct := case when v_first then public.commission_pct('referral_first_pct', 5) else public.commission_pct('referral_lifetime_pct', 2.5) end;
  v_cents := round(e.amount_cents * v_pct / 100.0);
  if v_cents <= 0 then return null; end if;
  insert into public.earnings (creator_id, kind, amount_cents, campaign_name, campaign_id, video_id, description, status, available_at,
                               source_creator_id, source_earning_id, created_by)
  values (v_sponsor, 'referral', v_cents, e.campaign_name, e.campaign_id, e.video_id,
          format('%s %% de %s (%s)', trim(to_char(v_pct, 'FM990.0#')), coalesce(v_name, 'tu invitado'), case when v_first then 'primera campaña' else 'de por vida' end),
          e.status, e.available_at, e.creator_id, e.id, p_actor)
  on conflict (source_earning_id) where kind = 'referral' do nothing
  returning id into v_id;
  if v_id is null then return null; end if;
  return jsonb_build_object('earning_id', v_id, 'creator_id', v_sponsor, 'cents', v_cents, 'pct', v_pct, 'first', v_first);
end $$;

-- ---------- 1. Cobro de un creador dado de baja, desde el admin ----------
-- El creador ya no puede entrar a pedirlo. Mismas reglas que request_payout (datos de cobro, un cobro abierto, todo el
-- disponible), sin el mínimo del panel. Queda en Actividad con el admin como actor.
create or replace function public.admin_request_payout(p_creator uuid, p_actor uuid, p_fee_pct numeric)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r jsonb;
begin
  if not exists (select 1 from public.creators where user_id = p_creator) then
    raise exception 'Creador no encontrado.' using hint = 'not_found';
  end if;
  if not public.creator_deleted(p_creator) then
    raise exception 'Esta cuenta no está dada de baja: el creador pide el cobro desde su panel.' using hint = 'not_deleted';
  end if;
  r := public.request_payout(p_creator, p_fee_pct, 1);
  perform public.log_activity(p_actor, 'payout.requested_by_admin', 'payout', r ->> 'payout_id',
                              r || jsonb_build_object('creator', p_creator));
  return r;
end $$;

-- ---------- 5. Pausa: también el plazo de publicación ----------
-- Igual que en la 20261105110200, más: al reanudar (a aprobada o en marcha) el plazo de publicación de los vídeos
-- aprobados sin publicar (sin enlace o con la publicación fallida) se alarga lo que duró la pausa.
create or replace function public.campaigns_on_status()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_reason text; v_label text; v_shift interval; v_end timestamptz;
begin
  if new.status = old.status then return null; end if;
  if new.status = 'cancelled' then
    v_reason := 'Campaña cancelada' || coalesce(': ' || nullif(trim(new.closed_reason), ''), '');
    update public.campaign_applications set status = 'rejected', counter_note = v_reason, decided_at = now()
      where campaign_id = new.id and status in ('requested', 'countered');
    update public.campaign_applications set status = 'removed', counter_note = v_reason, decided_at = now()
      where campaign_id = new.id and status = 'accepted';
    update public.campaign_videos set status = 'rejected', org_comment = v_reason
      where campaign_id = new.id and status in ('submitted', 'changes_requested');
    update public.campaign_budget_requests set status = 'cancelled', note = coalesce(note, v_reason)
      where campaign_id = new.id and status = 'pending';
    update public.campaign_change_requests set status = 'cancelled', admin_note = coalesce(admin_note, v_reason)
      where campaign_id = new.id and status = 'pending';
  elsif new.status = 'finished' then
    v_reason := 'Campaña terminada';
    update public.campaign_applications set status = 'rejected', counter_note = v_reason, decided_at = now()
      where campaign_id = new.id and status in ('requested', 'countered');
    update public.campaign_videos set status = 'rejected', org_comment = v_reason
      where campaign_id = new.id and status = 'changes_requested';
    update public.campaign_budget_requests set status = 'cancelled', note = coalesce(note, v_reason)
      where campaign_id = new.id and status = 'pending';
    update public.campaign_change_requests set status = 'cancelled', admin_note = coalesce(admin_note, v_reason)
      where campaign_id = new.id and status = 'pending';
  end if;

  -- Pausa: la actualización solo toca paused_at (no status), así que no vuelve a disparar este trigger.
  if new.status = 'paused' then
    update public.campaigns set paused_at = now() where id = new.id;
  elsif old.status = 'paused' then
    if new.status in ('approved', 'active') and old.paused_at is not null then
      v_shift := now() - old.paused_at;
      v_end := case when new.end_date is not null then ((new.end_date + 1)::timestamp at time zone 'Europe/Madrid') end;
      update public.campaign_applications a
         set deadline_at = greatest(a.deadline_at, least(a.deadline_at + v_shift, coalesce(v_end, 'infinity'::timestamptz)))
       where a.campaign_id = new.id and a.status = 'accepted' and a.deadline_at is not null
         and not exists (select 1 from public.campaign_videos v where v.application_id = a.id and v.status not in ('rejected', 'cancelled'));
      update public.campaign_videos v
         set publish_deadline_at = v.publish_deadline_at + v_shift
       where v.campaign_id = new.id and v.status = 'approved' and v.earning_id is null and v.publish_deadline_at is not null
         and coalesce(v.publication_status, 'pending') in ('pending', 'failed');
    end if;
    update public.campaigns set paused_at = null where id = new.id;
  end if;

  v_label := case new.status
    when 'pending_review' then 'en revisión por Viralizamos'
    when 'pending_approval' then 'esperando vuestra aprobación'
    when 'approved' then 'aprobada: los creadores ya la ven'
    when 'active' then 'en marcha'
    when 'paused' then 'pausada'
    when 'finished' then 'terminada'
    when 'cancelled' then 'cancelada'
    else null end;
  if v_label is not null then
    perform public.notify_org(new.org_id, 'campaign_status', '«' || new.name || '» está ' || v_label,
      case when new.status = 'cancelled' then nullif(trim(new.closed_reason), '') end, '/app/artista/campanas/' || new.id);
  end if;
  return null;
end $$;

-- ---------- 4. Liberar un aprobado sin pagar ----------
-- Igual que en la 20261105110200, salvo que con 'system' (caducidad diaria) solo libera los que siguen sin enlace o
-- con la publicación fallida: un vídeo retirado ('removed') se publicó y verificó, y decidir qué hacer con él es cosa
-- del admin (restaurarlo o liberarlo a mano).
create or replace function public.release_approved_video(p_video uuid, p_actor uuid, p_by text, p_reason text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v public.campaign_videos; c public.campaigns;
begin
  if p_by not in ('admin', 'system') then raise exception 'Actor no válido.'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Escribe el motivo: se lo enviamos al creador y a la organización.' using hint = 'no_reason'; end if;
  select * into v from public.campaign_videos where id = p_video;
  if not found then raise exception 'Vídeo no encontrado.' using hint = 'not_found'; end if;
  -- Orden de bloqueo: organización → campaña → vídeo.
  perform 1 from public.organizations where id = (select org_id from public.campaigns where id = v.campaign_id) for update;
  select * into c from public.campaigns where id = v.campaign_id for update;
  select * into v from public.campaign_videos where id = p_video for update;
  if v.status <> 'approved' then raise exception 'Solo se libera el compromiso de un vídeo aprobado.' using hint = 'not_approved'; end if;
  if v.earning_id is not null or v.payment_pending_at is not null or coalesce(v.publication_status, 'pending') = 'verified' then
    raise exception 'Este vídeo ya está pagado o con la publicación verificada: no hay compromiso que liberar. Si hay que devolver dinero, anula su movimiento.'
      using hint = 'paid';
  end if;
  if p_by = 'system' and coalesce(v.publication_status, 'pending') not in ('pending', 'failed') then return null; end if;
  update public.campaign_videos
    set status = 'rejected', org_comment = trim(p_reason),
        publication_status = null, publish_deadline_at = null,
        bonus_status = case when bonus_status in ('reserved', 'pending') then 'void' else bonus_status end,
        bonus_note = case when bonus_status in ('reserved', 'pending') then 'Aprobación liberada sin publicar: sin bonus.' else bonus_note end,
        bonus_evaluated_at = case when bonus_status in ('reserved', 'pending') then now() else bonus_evaluated_at end
    where id = v.id;
  perform public.log_activity(p_actor, 'video.commitment_released_by_' || p_by, 'campaign', v.campaign_id::text,
                              jsonb_build_object('video', v.id, 'creator', v.creator_id, 'reason', trim(p_reason), 'price_cents', v.price_cents,
                                                 'publication_status', v.publication_status, 'publish_deadline_at', v.publish_deadline_at,
                                                 'bonus_reserved_cents', case when v.bonus_status = 'reserved' then v.bonus_reserved_cents end));
  return jsonb_build_object('video_id', v.id, 'creator_id', v.creator_id, 'campaign_id', c.id, 'campaign_name', c.name, 'org_id', c.org_id,
                            'price_cents', coalesce(v.price_cents, 0), 'publication_status', coalesce(v.publication_status, 'pending'));
end $$;

-- ---------- 4. Caducidad diaria de los aprobados sin publicar ----------
-- Igual que en la 20261105110200, salvo: sin los retirados ('removed') y sin las campañas pausadas (el plazo no corre
-- en pausa y al reanudar se alarga). expire_unpublished_approvals_queued (20261105130100) llama a esta función.
create or replace function public.expire_unpublished_approvals(p_days int default 7)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r record; v_days int := greatest(coalesce(p_days, 7), 1); v_out jsonb := '[]'::jsonb; v_res jsonb;
begin
  for r in
    select v.id from public.campaign_videos v join public.campaigns c on c.id = v.campaign_id
    where v.status = 'approved' and v.earning_id is null and v.payment_pending_at is null
      and coalesce(v.publication_status, 'pending') in ('pending', 'failed')
      and c.status <> 'paused'
      and v.publish_deadline_at is not null and v.publish_deadline_at < now() - make_interval(days => v_days)
    order by c.org_id, v.campaign_id, v.id
  loop
    v_res := public.release_approved_video(r.id, null, 'system',
      'Aprobación caducada: el vídeo no se publicó en los ' || v_days || ' días siguientes al plazo de publicación.');
    if v_res is not null then v_out := v_out || jsonb_build_array(v_res); end if;
  end loop;
  return v_out;
end $$;

-- ---------- 6. Cola de avisos: reclamar antes de enviar ----------
alter table public.cron_notice_queue add column if not exists claimed_at timestamptz;
comment on column public.cron_notice_queue.claimed_at is 'Pasada de la tarea que está enviando el aviso (claim_cron_notices). Caduca a los 10 minutos: una pasada cortada no lo deja bloqueado.';

-- Reclama hasta p_limit avisos pendientes sin reclamar (o con el reclamo caducado) y los devuelve. Las filas que otra
-- pasada tiene bloqueadas se saltan (skip locked).
create or replace function public.claim_cron_notices(p_limit integer default 500)
returns table (id bigint, kind text, payload jsonb, attempts integer)
language sql security definer set search_path = public as $$
  update public.cron_notice_queue q set claimed_at = now()
   where q.id in (select x.id from public.cron_notice_queue x
                  where x.done_at is null and (x.claimed_at is null or x.claimed_at < now() - interval '10 minutes')
                  order by x.id
                  limit greatest(1, least(coalesce(p_limit, 500), 1000))
                  for update skip locked)
  returning q.id, q.kind, q.payload, q.attempts;
$$;

-- ---------- 8. Fuera de plazo: no en pausa ----------
-- Igual que en la 20261105100200 / 20261105130100, sin las campañas pausadas.
create or replace function public.application_overdue(a public.campaign_applications)
returns boolean language sql stable security definer set search_path = public as $$
  select a.status = 'accepted' and a.deadline_at is not null and a.deadline_at < now()
     and exists (select 1 from public.campaigns c where c.id = a.campaign_id and c.status in ('approved', 'active'))
     and not exists (select 1 from public.campaign_videos v where v.application_id = a.id and v.status not in ('rejected', 'cancelled'));
$$;

create or replace function public.admin_overdue_applications(p_limit integer default 20)
returns table (id uuid, campaign_id uuid, creator_id uuid, deadline_at timestamptz)
language sql stable security definer set search_path = public as $$
  select a.id, a.campaign_id, a.creator_id, a.deadline_at
  from public.campaign_applications a
  join public.campaigns c on c.id = a.campaign_id and c.status in ('approved', 'active')
  where a.status = 'accepted' and a.deadline_at is not null and a.deadline_at < now()
    and not exists (select 1 from public.campaign_videos v where v.application_id = a.id and v.status not in ('rejected', 'cancelled'))
  order by a.deadline_at, a.id
  limit greatest(1, least(coalesce(p_limit, 20), 200));
$$;

-- Igual que en la 20261105130100, salvo overdue (sin las campañas pausadas).
create or replace function public.admin_counts()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'pending_creators', (select count(*) from public.creators where review_status = 'pending'),
    'messages', (select count(*) from public.contact_messages where not handled),
    'payouts_open', (select count(*) from public.payouts where status in ('requested', 'invoice_received')),
    'payouts_stuck', (select count(*) from public.payouts where status = 'invoice_received' and coalesce(invoice_received_at, updated_at) < now() - interval '7 days'),
    'stats_pending', (select count(*) from public.stats_uploads where status = 'pending'),
    'applications', (select count(*) from public.campaign_applications where status = 'requested'),
    'links', (select count(*) from public.creator_accounts where link_status = 'pending' and link_code is not null),
    'videos_submitted', (select count(*) from public.campaign_videos where status = 'submitted'),
    'overdue', (select count(*) from public.campaign_applications a
                join public.campaigns c on c.id = a.campaign_id and c.status in ('approved', 'active')
                where a.status = 'accepted' and a.deadline_at is not null and a.deadline_at < now()
                  and not exists (select 1 from public.campaign_videos v where v.application_id = a.id and v.status not in ('rejected', 'cancelled'))),
    'campaigns_pending', (select count(*) from public.campaigns where status = 'pending_approval'),
    'campaigns_review', (select count(*) from public.campaigns where status = 'pending_review' and review_note is null),
    'change_requests', (select count(*) from public.campaign_change_requests where status = 'pending'),
    'budget_requests', (select count(*) from public.campaign_budget_requests where status = 'pending'),
    'publications_review', (select count(*) from public.campaign_videos
                             where status = 'approved' and publication_status = 'submitted'
                               and (verification is not null or publication_submitted_at < now() - interval '1 hour')),
    'publications_unpaid', (select count(*) from public.campaign_videos
                             where status = 'approved' and earning_id is null and payment_pending_at is not null),
    'bonus_unmeasured', (select count(*) from public.admin_bonus_unmeasured(null)),
    'invoices_overdue', (select count(*) from public.org_invoices where status = 'pending' and issued_at < (now() - interval '30 days')::date),
    'emails_failed', (select count(*) from public.email_log where status = 'failed' and created_at > now() - interval '7 days'),
    'approvals', (select count(*) from public.money_approvals where status = 'pending')
  );
$$;

-- ---------- Privilegios ----------
-- Solo service_role (política de la 20261104190000).
do $$
declare f regprocedure;
begin
  foreach f in array array[
    'public.org_money_summary(uuid)'::regprocedure,
    'public.pay_video(uuid, uuid)'::regprocedure,
    'public.release_creator_commitments(uuid, uuid, text)'::regprocedure,
    'public.create_referral_commission(uuid, uuid)'::regprocedure,
    'public.admin_request_payout(uuid, uuid, numeric)'::regprocedure,
    'public.campaigns_on_status()'::regprocedure,
    'public.release_approved_video(uuid, uuid, text, text)'::regprocedure,
    'public.expire_unpublished_approvals(integer)'::regprocedure,
    'public.claim_cron_notices(integer)'::regprocedure,
    'public.application_overdue(public.campaign_applications)'::regprocedure,
    'public.admin_overdue_applications(integer)'::regprocedure,
    'public.admin_counts()'::regprocedure]
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
