-- =====================================================================
-- Repaso de punta a punta · rendimiento y escala de las tareas programadas y de los paneles.
--
--  1. Avisos de la tarea «plazos» que sobreviven a un corte: finish_due_campaigns y expire_unpublished_approvals
--     cambian el estado y devuelven a quién avisar; si la función se cortaba mientras avisaba, los avisos que
--     faltaban se perdían (la campaña ya no volvía a salir). Las versiones *_queued hacen lo mismo y, en la misma
--     transacción, guardan cada aviso en la cola cron_notice_queue. La tarea la vacía con hora límite y lo que no
--     cabe (o falla) se reintenta en la siguiente pasada.
--  2. bonuses_to_evaluate(): los bonus en juego en el orden en que hay que evaluarlos (primero los que se deciden
--     hoy, después por fecha base), para que con la hora límite no se queden siempre los mismos sin evaluar.
--  3. pending_bonus_totals(): número e importe de los bonus pendientes, calculados en SQL (sin el tope de filas).
--  4. draft_deadline_applications(): aceptados con el plazo del borrador en un rango y sin ningún vídeo que cuente,
--     de campañas en curso (aviso de plazos de la tarea diaria), con orden total para paginar.
--  5. campaigns_availability(uuid[]): plazas ocupadas y bolsa libre de varias campañas en una sola llamada (listado
--     de campañas del creador; antes, una consulta por campaña).
--  6. Bandeja del admin: admin_bonus_unmeasured(limit) con la regla de admin_counts.bonus_unmeasured (y admin_counts
--     cuenta con ella: misma regla y mismas filas); «fuera de plazo» uniendo con las campañas en curso en lugar de
--     llamar a application_overdue fila a fila (misma regla que la 20261105100200).
--  7. Índices parciales de la bandeja (vídeos en revisión, propuestas pendientes, plazos de los aceptados), de la
--     cola de avisos y del orden (created_at desc, id desc) de los listados de movimientos.
-- Funciones nuevas: SECURITY DEFINER con search_path fijo, solo service_role (las llama el servidor con la clave de
-- servicio). Idempotente (create or replace / if not exists).
-- =====================================================================

-- ---------- 1. Cola de avisos de la tarea diaria ----------
create table if not exists public.cron_notice_queue (
  id bigserial primary key,
  kind text not null check (kind in ('campaign_finished', 'video_released')),
  payload jsonb not null,
  created_at timestamptz not null default now(),
  done_at timestamptz,
  attempts integer not null default 0
);
comment on table public.cron_notice_queue is 'Avisos pendientes de la tarea «plazos» (campañas terminadas por fecha, aprobados caducados). Se guardan en la misma transacción que el cambio de estado y se vacían con hora límite.';
create index if not exists cron_notice_queue_pending_idx on public.cron_notice_queue (id) where done_at is null;
alter table public.cron_notice_queue enable row level security;
revoke all on table public.cron_notice_queue from public, anon, authenticated;
revoke all on sequence public.cron_notice_queue_id_seq from public, anon, authenticated;
grant select, insert, update, delete on table public.cron_notice_queue to service_role;
grant usage, select on sequence public.cron_notice_queue_id_seq to service_role;

create or replace function public.finish_due_campaigns_queued()
returns integer language plpgsql security definer set search_path = public as $$
declare v jsonb := coalesce(public.finish_due_campaigns(), '[]'::jsonb);
begin
  insert into public.cron_notice_queue (kind, payload)
    select 'campaign_finished', e from jsonb_array_elements(v) e;
  return jsonb_array_length(v);
end $$;

create or replace function public.expire_unpublished_approvals_queued(p_days int default 7)
returns integer language plpgsql security definer set search_path = public as $$
declare v_days int := greatest(coalesce(p_days, 7), 1); v jsonb;
begin
  v := coalesce(public.expire_unpublished_approvals(v_days), '[]'::jsonb);
  insert into public.cron_notice_queue (kind, payload)
    select 'video_released', e || jsonb_build_object('days', v_days) from jsonb_array_elements(v) e;
  return jsonb_array_length(v);
end $$;

-- ---------- 2. Bonus por evaluar, en orden ----------
-- Prioridad 0 = se decide hoy: vídeo anulado o retirado (sin bonus), día del bonus alcanzado, objetivo alcanzado con
-- la publicación verificada (cargo) o sin verificar demasiado tiempo (perdido). Mismas reglas que evaluate_video_bonus.
create or replace function public.bonuses_to_evaluate()
returns table (id uuid, campaign_id uuid, creator_id uuid, bonus_reserved_cents integer, bonus_target_views bigint, views integer)
language sql stable security definer set search_path = public as $$
  select v.id, v.campaign_id, v.creator_id, v.bonus_reserved_cents, v.bonus_target_views, v.views
  from public.campaign_videos v
  cross join lateral (select coalesce(v.published_at, v.verified_at) as base,
                             greatest(1, coalesce(public.campaign_setting('bonus_day', '30')::int, 30)) as day) d
  where v.bonus_status in ('reserved', 'pending')
  order by
    case when v.status <> 'approved' or v.publication_status = 'removed' then 0
         when v.publication_status = 'verified' and d.base is not null and now() >= d.base + make_interval(days => d.day) then 0
         when v.publication_status = 'verified' and d.base is not null and v.bonus_status = 'reserved'
              and coalesce(v.views, 0) >= v.bonus_target_views then 0
         when (v.publication_status is distinct from 'verified' or d.base is null)
              and v.decided_at < now() - make_interval(days => d.day + 30) then 0
         else 1 end,
    d.base nulls last, v.id;
$$;

-- ---------- 3. Totales de bonus pendientes ----------
create or replace function public.pending_bonus_totals()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('count', count(*), 'cents', coalesce(sum(amount_cents), 0))
  from public.earnings where kind = 'bonus' and status = 'pending';
$$;

-- ---------- 4. Plazos del borrador por avisar ----------
create or replace function public.draft_deadline_applications(p_from timestamptz, p_to timestamptz)
returns table (id uuid, campaign_id uuid, creator_id uuid, deadline_at timestamptz)
language sql stable security definer set search_path = public as $$
  select a.id, a.campaign_id, a.creator_id, a.deadline_at
  from public.campaign_applications a
  join public.campaigns c on c.id = a.campaign_id and c.status in ('approved', 'active')
  where a.status = 'accepted' and a.deadline_at is not null and a.deadline_at >= p_from and a.deadline_at <= p_to
    and not exists (select 1 from public.campaign_videos v where v.application_id = a.id and v.status not in ('rejected', 'cancelled'))
  order by a.deadline_at, a.id;
$$;

-- ---------- 5. Disponibilidad de varias campañas ----------
-- Lo mismo que leía availabilityOf (src/lib/creator/campaign.ts) campaña a campaña: aceptados y bolsa libre
-- (campaign_free_cents, la misma que submit_video). Sin bolsa, free_cents = null.
create or replace function public.campaigns_availability(p_ids uuid[])
returns table (campaign_id uuid, creators_in integer, free_cents bigint)
language sql stable security definer set search_path = public as $$
  select c.id,
         (select count(*)::int from public.campaign_applications a where a.campaign_id = c.id and a.status = 'accepted'),
         case when c.budget_cents is null then null else public.campaign_free_cents(c.id) end
  from public.campaigns c
  where c.id = any (coalesce(p_ids, '{}'))
  order by c.id;
$$;

-- ---------- 6. Bandeja del admin ----------
-- Bonus en juego sin views medidas: la regla de la 20261105100500 (y de bonusUnmeasured en src/lib/bonus.ts). Sin
-- límite (p_limit null) para el contador; con límite (máx. 200) para la lista.
create or replace function public.admin_bonus_unmeasured(p_limit integer default 20)
returns table (id uuid, campaign_id uuid, creator_id uuid, bonus_reserved_cents integer, views_measured_at timestamptz, base_at timestamptz)
language sql stable security definer set search_path = public as $$
  select v.id, v.campaign_id, v.creator_id, v.bonus_reserved_cents, v.views_measured_at, d.base
  from public.campaign_videos v
  cross join lateral (select coalesce(v.published_at, v.verified_at) as base,
                             greatest(1, coalesce(public.campaign_setting('bonus_day', '30')::int, 30)) as day) d
  where v.status = 'approved' and v.publication_status = 'verified' and v.bonus_status in ('reserved', 'pending')
    and d.base is not null and now() >= d.base + make_interval(days => d.day - 3)
    and (v.views_measured_at is null or v.views_measured_at < now() - interval '2 days'
         or (now() >= d.base + make_interval(days => d.day)
             and (v.views_measured_at < d.base + make_interval(days => d.day - 1) or v.missing_checks > 0)))
  order by d.base, v.id
  limit case when p_limit is null then null else greatest(1, least(p_limit, 200)) end;
$$;

-- Fuera de plazo: misma regla que application_overdue (20261105100200), uniendo con las campañas en curso.
create or replace function public.admin_overdue_applications(p_limit integer default 20)
returns table (id uuid, campaign_id uuid, creator_id uuid, deadline_at timestamptz)
language sql stable security definer set search_path = public as $$
  select a.id, a.campaign_id, a.creator_id, a.deadline_at
  from public.campaign_applications a
  join public.campaigns c on c.id = a.campaign_id and c.status in ('approved', 'active', 'paused')
  where a.status = 'accepted' and a.deadline_at is not null and a.deadline_at < now()
    and not exists (select 1 from public.campaign_videos v where v.application_id = a.id and v.status not in ('rejected', 'cancelled'))
  order by a.deadline_at, a.id
  limit greatest(1, least(coalesce(p_limit, 20), 200));
$$;

-- Igual que en la 20261105100500, salvo overdue (unión con las campañas en curso) y bonus_unmeasured
-- (admin_bonus_unmeasured, la misma función que la lista de la bandeja).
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
                join public.campaigns c on c.id = a.campaign_id and c.status in ('approved', 'active', 'paused')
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

-- ---------- 7. Índices ----------
create index if not exists campaign_videos_submitted_idx on public.campaign_videos (updated_at) where status = 'submitted';
create index if not exists campaign_applications_requested_idx on public.campaign_applications (created_at) where status = 'requested';
create index if not exists campaign_applications_accepted_deadline_idx on public.campaign_applications (deadline_at) where status = 'accepted';
create index if not exists earnings_created_id_idx on public.earnings (created_at desc, id desc);
create index if not exists org_transactions_created_id_idx on public.org_transactions (created_at desc, id desc);

-- ---------- Privilegios ----------
do $$
declare f regprocedure;
begin
  foreach f in array array[
    'public.finish_due_campaigns_queued()'::regprocedure,
    'public.expire_unpublished_approvals_queued(integer)'::regprocedure,
    'public.bonuses_to_evaluate()'::regprocedure,
    'public.pending_bonus_totals()'::regprocedure,
    'public.draft_deadline_applications(timestamptz, timestamptz)'::regprocedure,
    'public.campaigns_availability(uuid[])'::regprocedure,
    'public.admin_bonus_unmeasured(integer)'::regprocedure,
    'public.admin_overdue_applications(integer)'::regprocedure,
    'public.admin_counts()'::regprocedure]
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
