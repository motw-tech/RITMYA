-- =====================================================================
-- «Fuera de plazo» con la misma regla en todas partes.
--
-- 20261105150200_creador_flujo cambió application_overdue (y los avisos y la caducidad) para no contar los plazos
-- mientras la organización está en pausa o el creador no está aprobado: esos plazos se congelan y se alargan al
-- volver. El contador de la bandeja (admin_counts.overdue), su lista (admin_overdue_applications) y el filtro
-- «plazos» (admin_pending_ids) seguían contándolos. Mismas funciones, mismo cuerpo, con las dos condiciones nuevas.
-- Idempotente; firmas y permisos sin cambios.
-- =====================================================================

create or replace function public.admin_overdue_applications(p_limit integer default 20)
returns table (id uuid, campaign_id uuid, creator_id uuid, deadline_at timestamptz)
language sql stable security definer set search_path = public as $$
  select a.id, a.campaign_id, a.creator_id, a.deadline_at
  from public.campaign_applications a
  join public.campaigns c on c.id = a.campaign_id and c.status in ('approved', 'active')
                join public.organizations o on o.id = c.org_id and o.status <> 'paused'
                join public.creators cr on cr.user_id = a.creator_id and cr.review_status = 'approved'
  where a.status = 'accepted' and a.deadline_at is not null and a.deadline_at < now()
    and not exists (select 1 from public.campaign_videos v where v.application_id = a.id and v.status not in ('rejected', 'cancelled'))
  order by a.deadline_at, a.id
  limit greatest(1, least(coalesce(p_limit, 20), 200));
$$;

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
                join public.organizations o on o.id = c.org_id and o.status <> 'paused'
                join public.creators cr on cr.user_id = a.creator_id and cr.review_status = 'approved'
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
                join public.organizations o on o.id = c.org_id and o.status <> 'paused'
                join public.creators cr on cr.user_id = a.creator_id and cr.review_status = 'approved'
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
