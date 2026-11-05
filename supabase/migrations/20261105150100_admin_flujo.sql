-- =====================================================================
-- Repaso de punta a punta · flujo del admin.
--
--  1. reverse_org_transaction: si la anulación resta saldo (un ingreso, con su comisión devuelta, o un ajuste a
--     favor), aplica la regla de la devolución (E4): saldo + crédito permitido − comprometido tiene que cubrirla.
--  2. add_earning: no se carga un bonus a la organización si el creador dio de baja su cuenta (creator_deleted).
--  3. Comisiones de referido huérfanas ya compensadas: earnings.reconciled_at / reconciled_by / reconciled_note y
--     resolve_referral_orphan() (admin activo con «Mover dinero», nota obligatoria, queda en Actividad). La
--     conciliación (reconciliation_report) ya no las saca cada día.
--  4. admin_counts: + payment_incidents (incidencias de la pasarela sin resolver).
--  5. admin_pending_ids(kind, limit, offset): las mismas reglas que admin_counts, agrupadas por campaña (o por
--     creador en «vinculaciones»), para que cada «ver todos» de la bandeja lleve a una lista con esos elementos
--     (Campañas?pendiente=… y Creadores?pendiente=vinculaciones).
--  6. money_approvals.kind admite 'admin_revoke' (revocar un admin con la doble aprobación activa, lo ejecuta la app
--     al aprobarlo, src/lib/money-ops.ts). Se copia el CHECK más reciente (20261105120300_seguridad_permisos.sql)
--     entero y se añade el tipo nuevo.
-- Las funciones redefinidas copian entera su última versión (se indica cuál) y cambian solo lo descrito; mismas
-- firmas. Idempotente (create or replace / if not exists). SECURITY DEFINER con search_path fijo, solo service_role.
-- =====================================================================

-- ---------- 3. Columnas: referidos huérfanos compensados ----------
alter table public.earnings add column if not exists reconciled_at timestamptz;
alter table public.earnings add column if not exists reconciled_by uuid;
alter table public.earnings add column if not exists reconciled_note text;

-- ---------- 6. Tipos de aprobación ----------
alter table public.money_approvals drop constraint if exists money_approvals_kind_check;
alter table public.money_approvals add constraint money_approvals_kind_check
  check (kind in ('payout_paid', 'earning', 'org_transaction', 'payout_batch_confirm', 'payout_adyen',
                  'org_tx_reverse', 'earning_status', 'org_credit', 'dual_approval_config', 'strike_penalty',
                  'payout_batch_cancel', 'payout_return', 'admin_permissions', 'admin_revoke'));

-- ---------- 1. Anulación de un movimiento de la organización ----------
-- Igual que en la 20261104090200_rpc_dinero.sql, salvo la comprobación de saldo cuando la anulación resta.
create or replace function public.reverse_org_transaction(p_tx uuid, p_actor uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare t public.org_transactions; f public.org_transactions; v_rev uuid; v_total bigint;
        v_fees bigint; v_delta bigint; v_balance bigint; v_committed bigint; v_credit bigint;
begin
  if coalesce(trim(p_reason), '') = '' then raise exception 'Escribe el motivo de la anulación.' using hint = 'no_reason'; end if;
  select * into t from public.org_transactions where id = p_tx;
  if not found then raise exception 'Movimiento no encontrado.' using hint = 'not_found'; end if;
  perform 1 from public.organizations where id = t.org_id for update;
  select * into t from public.org_transactions where id = p_tx for update;
  if t.kind not in ('deposit', 'refund', 'adjustment') then
    raise exception 'Este movimiento no se anula aquí: los cargos de vídeos se anulan desde el movimiento del creador y la comisión, anulando su ingreso.' using hint = 'bad_kind';
  end if;
  if t.reversal_of is not null then raise exception 'Este movimiento ya es una anulación.' using hint = 'is_reversal'; end if;
  if exists (select 1 from public.org_transactions where reversal_of = t.id) then raise exception 'Este movimiento ya está anulado.' using hint = 'already_reversed'; end if;
  -- Si la anulación resta saldo (anular un ingreso, con su comisión devuelta, o un ajuste a favor), la misma regla
  -- que una devolución (E4): no puede dejar sin cubrir lo comprometido en vídeos aprobados sin pagar y bonus
  -- reservados, contando el crédito permitido de la organización.
  select coalesce(sum(-x.amount_cents), 0) into v_fees from public.org_transactions x
   where x.parent_id = t.id and x.kind = 'fee' and not exists (select 1 from public.org_transactions r where r.reversal_of = x.id);
  v_delta := -t.amount_cents + v_fees;
  if v_delta < 0 then
    select coalesce(sum(amount_cents), 0) into v_balance from public.org_transactions where org_id = t.org_id;
    select coalesce(sum(public.campaign_committed(c.id)), 0) into v_committed from public.campaigns c where c.org_id = t.org_id;
    select coalesce(credit_limit_cents, 0) into v_credit from public.organizations where id = t.org_id;
    if v_balance + v_credit - v_committed + v_delta < 0 then
      if v_committed > 0 then
        raise exception 'No se puede anular: resta % y el saldo es % (crédito permitido %), con % comprometidos en vídeos aprobados sin pagar y bonus reservados. Como máximo se pueden retirar %.',
          public.fmt_eur(-v_delta), public.fmt_eur(v_balance), public.fmt_eur(v_credit), public.fmt_eur(v_committed), public.fmt_eur(greatest(v_balance + v_credit - v_committed, 0))
          using hint = 'insufficient_balance';
      end if;
      raise exception 'No se puede anular: resta % y el saldo es % (crédito permitido %).', public.fmt_eur(-v_delta), public.fmt_eur(v_balance), public.fmt_eur(v_credit)
        using hint = 'insufficient_balance';
    end if;
  end if;
  insert into public.org_transactions (org_id, kind, amount_cents, reason, campaign_id, reversal_of, created_by)
  values (t.org_id, 'adjustment', -t.amount_cents, 'Anulación de «' || coalesce(t.reason, t.kind) || '»: ' || trim(p_reason), t.campaign_id, t.id, p_actor)
  returning id into v_rev;
  v_total := -t.amount_cents;
  for f in select * from public.org_transactions x where x.parent_id = t.id and x.kind = 'fee'
             and not exists (select 1 from public.org_transactions r where r.reversal_of = x.id) for update loop
    insert into public.org_transactions (org_id, kind, amount_cents, reason, reversal_of, created_by)
    values (f.org_id, 'adjustment', -f.amount_cents, 'Anulación de la comisión de servicio: ' || trim(p_reason), f.id, p_actor);
    v_total := v_total - f.amount_cents;
  end loop;
  perform public.log_activity(p_actor, 'org.tx_reversed', 'organization', t.org_id::text,
                              jsonb_build_object('tx', t.id, 'reversal', v_rev, 'cents', v_total, 'reason', p_reason));
  return jsonb_build_object('reversal_id', v_rev, 'delta_cents', v_total, 'balance_cents', public.org_balance(t.org_id));
end $$;

-- ---------- 2. Bonus o ajuste a mano ----------
-- Igual que en la 20261105110100_pagos_libro.sql, salvo el bloqueo de cargos a la organización para cuentas dadas de baja.
create or replace function public.add_earning(p_creator uuid, p_kind text, p_cents int, p_status text, p_campaign uuid, p_sound text,
                                              p_description text, p_cost_bearer text, p_actor uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare c public.campaigns; o public.organizations; v_balance bigint; v_spent bigint; v_committed bigint; v_unpaid bigint := 0;
        v_id uuid; v_ref jsonb; v_name text; v_bearer text;
begin
  if p_kind not in ('bonus', 'adjustment') then raise exception 'Solo se pueden añadir bonus o ajustes a mano.' using hint = 'bad_kind'; end if;
  if p_status not in ('pending', 'available') then raise exception 'Estado no válido.'; end if;
  if p_cents is null or p_cents = 0 then raise exception 'El importe no puede ser 0.' using hint = 'zero'; end if;
  if p_kind = 'bonus' and p_cents < 0 then raise exception 'Un bonus tiene que ser positivo. Para quitar dinero usa un ajuste.' using hint = 'negative_bonus'; end if;
  if p_kind = 'adjustment' and coalesce(trim(p_description), '') = '' then
    raise exception 'Escribe el motivo del ajuste: el creador lo verá en sus movimientos.' using hint = 'no_reason';
  end if;
  v_bearer := case when p_kind = 'bonus' then coalesce(p_cost_bearer, 'viralizamos') else p_cost_bearer end;
  if v_bearer is not null and v_bearer not in ('org', 'viralizamos') then raise exception 'Indica quién paga.'; end if;
  if v_bearer = 'org' and p_campaign is null then raise exception 'Para cargarlo a la organización elige la campaña.' using hint = 'no_campaign'; end if;
  if v_bearer = 'org' and p_kind <> 'bonus' then raise exception 'Solo los bonus se cargan a la organización.'; end if;
  if not exists (select 1 from public.creators where user_id = p_creator) then raise exception 'Creador no encontrado.' using hint = 'not_found'; end if;
  -- Una cuenta dada de baja no genera más cargos a la organización (sus vídeos sin pagar ya se liberaron).
  if v_bearer = 'org' and public.creator_deleted(p_creator) then
    raise exception 'Este creador dio de baja su cuenta: no se le puede cargar un bonus a la organización. Si hay que compensarle, que lo asuma Viralizamos.' using hint = 'creator_deleted';
  end if;

  if p_campaign is not null then
    select * into o from public.organizations where id = (select org_id from public.campaigns where id = p_campaign) for update;
    select * into c from public.campaigns where id = p_campaign for update;
    if not found then raise exception 'Campaña no encontrada.' using hint = 'not_found'; end if;
  end if;

  if v_bearer = 'org' then
    v_spent := public.campaign_spent(c.id);
    v_committed := public.campaign_committed(c.id);
    if c.budget_cents is not null and v_spent + v_committed + p_cents > c.budget_cents then
      if v_committed > 0 then
        raise exception 'No queda bolsa suficiente en la campaña: quedan % libres (hay % reservados para bonus y vídeos por publicar) y el bonus es de %.',
          public.fmt_eur(greatest(c.budget_cents - v_spent - v_committed, 0)), public.fmt_eur(v_committed), public.fmt_eur(p_cents) using hint = 'budget_exceeded';
      end if;
      raise exception 'No queda bolsa suficiente en la campaña: quedan % y el bonus es de %.',
        public.fmt_eur(greatest(c.budget_cents - v_spent, 0)), public.fmt_eur(p_cents) using hint = 'budget_exceeded';
    end if;
    select coalesce(sum(amount_cents), 0) into v_balance from public.org_transactions where org_id = o.id;
    if public.video_pay_on() = 'publication' then
      select coalesce(sum(x.price_cents), 0) into v_unpaid
      from public.campaign_videos x join public.campaigns xc on xc.id = x.campaign_id
      where xc.org_id = o.id and x.status = 'approved' and x.earning_id is null;
    end if;
    if v_balance + o.credit_limit_cents - v_unpaid - p_cents < 0 then
      if v_unpaid > 0 then
        raise exception 'La organización no tiene saldo suficiente: quedan % y ya hay % comprometidos en vídeos aprobados que se pagan al publicarse; el bonus es de %.',
          public.fmt_eur(v_balance), public.fmt_eur(v_unpaid), public.fmt_eur(p_cents) using hint = 'insufficient_balance';
      end if;
      raise exception 'La organización no tiene saldo suficiente: quedan % y el bonus es de %.', public.fmt_eur(v_balance), public.fmt_eur(p_cents) using hint = 'insufficient_balance';
    end if;
  end if;

  insert into public.earnings (creator_id, kind, amount_cents, campaign_name, campaign_id, sound, description, status, available_at, cost_bearer, created_by)
  values (p_creator, p_kind, p_cents, c.name, c.id, nullif(trim(p_sound), ''), nullif(trim(p_description), ''), p_status,
          case when p_status = 'available' then now() end, v_bearer, p_actor)
  returning id into v_id;

  if v_bearer = 'org' then
    select display_name into v_name from public.creators where user_id = p_creator;
    insert into public.org_transactions (org_id, kind, amount_cents, reason, campaign_id, earning_id, budget_used_cents, created_by)
    values (o.id, 'charge', -p_cents, 'Bonus de ' || coalesce(v_name, 'creador') || coalesce(' · ' || nullif(trim(p_description), ''), ''), c.id, v_id, p_cents, p_actor);
  end if;

  v_ref := public.create_referral_commission(v_id, p_actor);
  perform public.log_activity(p_actor, 'earning.add', 'earning', v_id::text,
                              jsonb_build_object('creator_id', p_creator, 'kind', p_kind, 'cents', p_cents, 'campaign_id', p_campaign, 'cost_bearer', v_bearer, 'referral', v_ref));
  return jsonb_build_object('earning_id', v_id, 'referral', v_ref, 'charged_org', v_bearer = 'org');
end $$;

-- ---------- 3. Conciliación ----------
-- Igual que en la 20261105110100_pagos_libro.sql, salvo que las comisiones de referido huérfanas ya compensadas no salen.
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
    from public.earnings e join lateral (select coalesce(sum(t.budget_used_cents), 0) as used, count(*) as n from public.org_transactions t where t.earning_id = e.id) s on true
    where (e.kind = 'video' or (e.kind = 'bonus' and e.cost_bearer = 'org'))
      and s.used <> case when e.status = 'cancelled' then 0 else e.amount_cents end), '[]'::jsonb);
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

-- Marca como compensada una comisión de referido viva cuyo movimiento de origen se canceló (el admin ya hizo el
-- ajuste a mano). Solo un admin activo con «Mover dinero»; la nota explica qué se hizo.
create or replace function public.resolve_referral_orphan(p_earning uuid, p_actor uuid, p_note text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r public.earnings; v_source_status text;
begin
  if coalesce(trim(p_note), '') = '' then raise exception 'Explica cómo se ha compensado (por ejemplo, el ajuste que has hecho).' using hint = 'no_note'; end if;
  if p_actor is null or not exists (select 1 from public.profiles where id = p_actor and role = 'admin' and status = 'active'
                                     and (admin_permissions is null or 'money.adjust' = any (admin_permissions))) then
    raise exception 'Solo un administrador con «Mover dinero» puede marcarla como resuelta.' using errcode = '42501';
  end if;
  select * into r from public.earnings where id = p_earning for update;
  if not found or r.kind <> 'referral' then raise exception 'Comisión de referido no encontrada.' using hint = 'not_found'; end if;
  if r.reconciled_at is not null then raise exception 'Esta comisión ya estaba marcada como resuelta.' using hint = 'resolved'; end if;
  select status into v_source_status from public.earnings where id = r.source_earning_id;
  if r.status = 'cancelled' or v_source_status is distinct from 'cancelled' then
    raise exception 'Esta comisión ya no es una diferencia de la conciliación.' using hint = 'not_orphan';
  end if;
  update public.earnings set reconciled_at = now(), reconciled_by = p_actor, reconciled_note = left(trim(p_note), 500) where id = r.id;
  perform public.log_activity(p_actor, 'earning.orphan_resolved', 'earning', r.id::text,
                              jsonb_build_object('creator_id', r.creator_id, 'cents', r.amount_cents, 'source_earning_id', r.source_earning_id, 'note', p_note));
  return jsonb_build_object('earning_id', r.id, 'creator_id', r.creator_id);
end $$;

-- ---------- 4. Contadores de la bandeja ----------
-- Igual que en la 20261105140200_dinero_estados.sql, más las incidencias de la pasarela sin resolver.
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
    'approvals', (select count(*) from public.money_approvals where status = 'pending'),
    'payment_incidents', (select count(*) from public.payment_incidents where resolved_at is null)
  );
$$;

-- ---------- 5. Listas de «ver todos» de la bandeja ----------
-- Ids de campaña (o de creador en 'vinculaciones') con elementos pendientes de cada tipo, con las MISMAS reglas que
-- admin_counts: número de elementos, el más antiguo y el total de ids (para paginar). Lo más antiguo primero.
create or replace function public.admin_pending_ids(p_kind text, p_limit integer default 50, p_offset integer default 0)
returns table (id uuid, items bigint, oldest timestamptz, total bigint)
language sql stable security definer set search_path = public as $$
  with base (id, ts) as (
    select a.creator_id, a.link_requested_at from public.creator_accounts a
     where p_kind = 'vinculaciones' and a.link_status = 'pending' and a.link_code is not null
    union all
    select a.campaign_id, a.created_at from public.campaign_applications a
     where p_kind = 'propuestas' and a.status = 'requested'
    union all
    select v.campaign_id, v.updated_at from public.campaign_videos v
     where p_kind = 'videos' and v.status = 'submitted'
    union all
    select v.campaign_id, v.publication_submitted_at from public.campaign_videos v
     where p_kind = 'publicaciones' and v.status = 'approved' and v.publication_status = 'submitted'
       and (v.verification is not null or v.publication_submitted_at < now() - interval '1 hour')
    union all
    select v.campaign_id, v.payment_pending_at from public.campaign_videos v
     where p_kind = 'sin-saldo' and v.status = 'approved' and v.earning_id is null and v.payment_pending_at is not null
    union all
    select b.campaign_id, b.base_at from public.admin_bonus_unmeasured(null) b
     where p_kind = 'bonus'
    union all
    select a.campaign_id, a.deadline_at from public.campaign_applications a
      join public.campaigns c on c.id = a.campaign_id and c.status in ('approved', 'active')
     where p_kind = 'plazos' and a.status = 'accepted' and a.deadline_at is not null and a.deadline_at < now()
       and not exists (select 1 from public.campaign_videos v where v.application_id = a.id and v.status not in ('rejected', 'cancelled'))
    union all
    select r.campaign_id, r.created_at from public.campaign_change_requests r
     where p_kind = 'cambios' and r.status = 'pending'
    union all
    select r.campaign_id, r.created_at from public.campaign_budget_requests r
     where p_kind = 'ampliaciones' and r.status = 'pending'
  ), g as (
    select base.id, count(*) as items, min(base.ts) as oldest from base where base.id is not null group by base.id
  )
  select g.id, g.items, g.oldest, count(*) over () as total
  from g
  order by g.oldest nulls last, g.id
  limit greatest(1, least(coalesce(p_limit, 50), 200)) offset greatest(coalesce(p_offset, 0), 0);
$$;

-- ---------- Privilegios ----------
-- Solo service_role (política de la 20261104190000).
do $$
declare f regprocedure;
begin
  foreach f in array array[
    'public.reverse_org_transaction(uuid, uuid, text)'::regprocedure,
    'public.add_earning(uuid, text, integer, text, uuid, text, text, text, uuid)'::regprocedure,
    'public.reconciliation_report()'::regprocedure,
    'public.resolve_referral_orphan(uuid, uuid, text)'::regprocedure,
    'public.admin_counts()'::regprocedure,
    'public.admin_pending_ids(text, integer, integer)'::regprocedure]
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
