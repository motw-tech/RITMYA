-- Lo pendiente que ve el creador en Mi dinero (11/11/2026): lo que le llegará, sin el sobreprecio de las propuestas antiguas
-- y sin la comisión de Ritmya (creator_net_cents), como el movimiento que se le abona al pagar el vídeo.
-- Igual que en 20261104180000_borrador_views_bonus.sql salvo in_review_cents y awaiting_publication_cents.
create or replace function public.creator_money_summary(p_creator uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  if not (public.is_service() or public.is_admin() or p_creator = auth.uid()) then
    raise exception 'Sin permiso.' using errcode = '42501';
  end if;
  select jsonb_build_object(
    'generated_cents', coalesce(sum(amount_cents) filter (where status <> 'cancelled'), 0),
    'available_cents', coalesce(sum(amount_cents) filter (where status = 'available' and payout_id is null), 0),
    'reserved_cents', coalesce(sum(amount_cents) filter (where status = 'available' and payout_id is not null), 0),
    'pending_cents', coalesce(sum(amount_cents) filter (where status = 'pending'), 0),
    'pending_bonus_cents', coalesce(sum(amount_cents) filter (where status = 'pending' and kind = 'bonus'), 0),
    'paid_gross_cents', coalesce(sum(amount_cents) filter (where status = 'paid'), 0),
    'bonus_cents', coalesce(sum(amount_cents) filter (where kind = 'bonus' and status <> 'cancelled'), 0)
  ) into r
  from public.earnings where creator_id = p_creator;
  r := r || (
    select jsonb_build_object(
      'paid_net_cents', coalesce(sum(coalesce(net_cents, amount_cents)) filter (where status = 'paid'), 0),
      'requested_net_cents', coalesce(sum(coalesce(net_cents, amount_cents)) filter (where status in ('requested', 'invoice_received')), 0),
      'requested_gross_cents', coalesce(sum(amount_cents) filter (where status in ('requested', 'invoice_received')), 0),
      'open_payouts', count(*) filter (where status in ('requested', 'invoice_received'))
    ) from public.payouts where creator_id = p_creator);
  return r || (
    select jsonb_build_object(
      -- Borradores en revisión (al precio acordado), aprobados que se pagan al verificar la publicación y bonus reservados.
      'in_review_cents', coalesce(sum(public.creator_net_cents(a.agreed_cents, a.markup_pct, a.creator_fee_pct)) filter (where v.status = 'submitted' and a.status = 'accepted'), 0),
      'in_review_videos', count(*) filter (where v.status = 'submitted' and a.status = 'accepted'),
      'awaiting_publication_cents', coalesce(sum(public.creator_net_cents(v.price_cents, a.markup_pct, a.creator_fee_pct)) filter (where v.status = 'approved' and v.earning_id is null), 0),
      'bonus_possible_cents', coalesce(sum(v.bonus_reserved_cents) filter (where v.status = 'approved' and v.bonus_status = 'reserved'), 0)
    ) from public.campaign_videos v left join public.campaign_applications a on a.id = v.application_id where v.creator_id = p_creator);
end $$;
