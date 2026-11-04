-- =====================================================================
-- Repaso final de la auditoría 2026-11: panel de admin (issues de prioridad media y baja).
--
--  1. Doble aprobación (#316, #318, #319, #342):
--     · money_approvals admite anular movimientos de organizaciones (org_tx_reverse), cambiar el estado de un
--       movimiento del creador (earning_status), cambiar el crédito permitido de una organización (org_credit) y
--       desactivar o subir el umbral de doble aprobación (dual_approval_config);
--     · quien pidió una aprobación puede retirarla (estado 'cancelled', sin decided_by: no rompe la regla de los
--       cuatro ojos);
--     · request_id (único) en money_approvals: un doble envío no crea dos peticiones iguales.
--  2. Bonus y ajustes idempotentes (#342): earnings.request_id único y add_earning_once, que envuelve add_earning
--     y devuelve duplicate = true si ese request_id ya se registró (con bloqueo, también con envíos simultáneos).
--  3. Bandeja (#324): admin_counts cuenta las ampliaciones de bolsa pendientes (budget_requests) y deja fuera de
--     campaigns_review las campañas devueltas a la organización (review_note sin reenvío), que esperan a ella.
-- Idempotente (if not exists / create or replace). Las funciones nuevas quedan solo para service_role (política
-- de privilegios de la 20261104190000).
-- =====================================================================

-- ---------- 1. Doble aprobación ----------
alter table public.money_approvals drop constraint if exists money_approvals_kind_check;
alter table public.money_approvals add constraint money_approvals_kind_check
  check (kind in ('payout_paid', 'earning', 'org_transaction', 'payout_batch_confirm', 'payout_adyen',
                  'org_tx_reverse', 'earning_status', 'org_credit', 'dual_approval_config'));

alter table public.money_approvals drop constraint if exists money_approvals_status_check;
alter table public.money_approvals add constraint money_approvals_status_check
  check (status in ('pending', 'approved', 'rejected', 'failed', 'cancelled'));

alter table public.money_approvals add column if not exists request_id uuid;
comment on column public.money_approvals.request_id is 'Clave de idempotencia del formulario que pidió la aprobación: un doble envío no crea dos peticiones (#342).';
create unique index if not exists money_approvals_request_id_key on public.money_approvals (request_id) where request_id is not null;

-- ---------- 2. Bonus y ajustes idempotentes ----------
alter table public.earnings add column if not exists request_id uuid;
comment on column public.earnings.request_id is 'Clave de idempotencia del alta manual (bonus o ajuste) desde el admin (#342).';
create unique index if not exists earnings_request_id_key on public.earnings (request_id) where request_id is not null;

-- Igual que add_earning, pero con clave de idempotencia: si ese request_id ya creó un movimiento, lo devuelve
-- (duplicate = true) sin crear otro. El bloqueo consultivo serializa dos envíos simultáneos del mismo formulario.
create or replace function public.add_earning_once(p_request_id uuid, p_creator uuid, p_kind text, p_cents int, p_status text,
                                                   p_campaign uuid, p_sound text, p_description text, p_cost_bearer text, p_actor uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_existing uuid; r jsonb;
begin
  if p_request_id is null then
    return public.add_earning(p_creator, p_kind, p_cents, p_status, p_campaign, p_sound, p_description, p_cost_bearer, p_actor) || jsonb_build_object('duplicate', false);
  end if;
  perform pg_advisory_xact_lock(hashtextextended('earning:' || p_request_id::text, 0));
  select id into v_existing from public.earnings where request_id = p_request_id;
  if found then
    return jsonb_build_object('earning_id', v_existing, 'duplicate', true, 'referral', null, 'charged_org', false);
  end if;
  r := public.add_earning(p_creator, p_kind, p_cents, p_status, p_campaign, p_sound, p_description, p_cost_bearer, p_actor);
  update public.earnings set request_id = p_request_id where id = (r ->> 'earning_id')::uuid;
  return r || jsonb_build_object('duplicate', false);
end $$;

-- ---------- 3. Contadores de la bandeja ----------
-- budget_requests: ampliaciones de bolsa sin aplicar (las decide el admin si no llega el ingreso).
-- campaigns_review: solo las que esperan al admin; las devueltas con comentarios (review_note) esperan a la
-- organización hasta que la reenvía (al reenviar se vacía review_note).
create or replace function public.admin_counts()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'pending_creators', (select count(*) from public.creators where review_status = 'pending'),
    'messages', (select count(*) from public.contact_messages where not handled),
    'payouts_open', (select count(*) from public.payouts where status in ('requested', 'invoice_received')),
    'payouts_stuck', (select count(*) from public.payouts where status = 'invoice_received' and updated_at < now() - interval '7 days'),
    'stats_pending', (select count(*) from public.stats_uploads where status = 'pending'),
    'applications', (select count(*) from public.campaign_applications where status = 'requested'),
    'links', (select count(*) from public.creator_accounts where link_status = 'pending' and link_code is not null),
    'videos_submitted', (select count(*) from public.campaign_videos where status = 'submitted'),
    'overdue', (select count(*) from public.campaign_applications a
                 where a.status = 'accepted' and a.deadline_at < now()
                   and not exists (select 1 from public.campaign_videos v where v.application_id = a.id)),
    'campaigns_pending', (select count(*) from public.campaigns where status = 'pending_approval'),
    'campaigns_review', (select count(*) from public.campaigns where status = 'pending_review' and review_note is null),
    'change_requests', (select count(*) from public.campaign_change_requests where status = 'pending'),
    'budget_requests', (select count(*) from public.campaign_budget_requests where status = 'pending'),
    'publications_review', (select count(*) from public.campaign_videos
                             where status = 'approved' and publication_status = 'submitted'
                               and (verification is not null or publication_submitted_at < now() - interval '1 hour')),
    'invoices_overdue', (select count(*) from public.org_invoices where status = 'pending' and issued_at < (now() - interval '30 days')::date),
    'emails_failed', (select count(*) from public.email_log where status = 'failed' and created_at > now() - interval '7 days'),
    'approvals', (select count(*) from public.money_approvals where status = 'pending')
  );
$$;

-- ---------- Privilegios ----------
-- Todas las funciones de este archivo solo para service_role (política de la 20261104190000).
do $$
declare f regprocedure;
begin
  foreach f in array array[
    'public.add_earning_once(uuid, uuid, text, integer, text, uuid, text, text, text, uuid)'::regprocedure,
    'public.admin_counts()'::regprocedure]
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
