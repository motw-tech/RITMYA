-- =====================================================================
-- Contadores de la bandeja del admin (repaso punta a punta). Va después de 20261105100100 (payment_pending_at) y de
-- 20261105100300 (payouts.invoice_received_at). Misma firma; solo service_role.
-- =====================================================================

-- Igual que en la 20261104210200 (con budget_requests y campaigns_review sin las devueltas) más:
--  · payouts_stuck: cuenta desde que llegó la factura (invoice_received_at, 20261105100300), no desde el último cambio;
--  · publications_unpaid: publicaciones verificadas cuyo pago espera saldo de la organización;
--  · bonus_unmeasured: bonus en juego (reservado o pendiente) a 3 días o menos de su día (o pasado) sin una
--    medición de views en los últimos 2 días o, pasado el día, sin la medición que necesita evaluate_video_bonus.
--    La misma regla que bonusUnmeasured() en src/lib/bonus.ts (lista de la bandeja).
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
    'overdue', (select count(*) from public.campaign_applications a where a.status = 'accepted' and public.application_overdue(a)),
    'campaigns_pending', (select count(*) from public.campaigns where status = 'pending_approval'),
    'campaigns_review', (select count(*) from public.campaigns where status = 'pending_review' and review_note is null),
    'change_requests', (select count(*) from public.campaign_change_requests where status = 'pending'),
    'budget_requests', (select count(*) from public.campaign_budget_requests where status = 'pending'),
    'publications_review', (select count(*) from public.campaign_videos
                             where status = 'approved' and publication_status = 'submitted'
                               and (verification is not null or publication_submitted_at < now() - interval '1 hour')),
    'publications_unpaid', (select count(*) from public.campaign_videos
                             where status = 'approved' and earning_id is null and payment_pending_at is not null),
    'bonus_unmeasured', (select count(*) from public.campaign_videos v
                          cross join lateral (select coalesce(v.published_at, v.verified_at) as base,
                                                     greatest(1, coalesce(public.campaign_setting('bonus_day', '30')::int, 30)) as day) d
                          where v.status = 'approved' and v.publication_status = 'verified' and v.bonus_status in ('reserved', 'pending')
                            and d.base is not null and now() >= d.base + make_interval(days => d.day - 3)
                            and (v.views_measured_at is null or v.views_measured_at < now() - interval '2 days'
                                 or (now() >= d.base + make_interval(days => d.day)
                                     and (v.views_measured_at < d.base + make_interval(days => d.day - 1) or v.missing_checks > 0)))),
    'invoices_overdue', (select count(*) from public.org_invoices where status = 'pending' and issued_at < (now() - interval '30 days')::date),
    'emails_failed', (select count(*) from public.email_log where status = 'failed' and created_at > now() - interval '7 days'),
    'approvals', (select count(*) from public.money_approvals where status = 'pending')
  );
$$;

revoke execute on function public.admin_counts() from public, anon, authenticated;
grant execute on function public.admin_counts() to service_role;
