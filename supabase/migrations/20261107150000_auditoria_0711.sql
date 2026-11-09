-- Arreglos de la auditoría del 07/11/2026.
--  1. El 20 % de servicio no se puede leer con la sesión de un miembro de la organización (organizations.service_pct ni
--     los movimientos de comisión ni sus anulaciones). El panel del artista ya lee su organización con la service role.
--  2. Contabilidad: cada movimiento cuenta en el mes de su propia fecha y con su signo; las anulaciones restan en el
--     mes en que se hacen en lugar de borrar el movimiento original de su mes.

-- ---------- 1. El 20 % oculto al artista ----------
revoke select on public.organizations from authenticated;
grant select (id, name, type, status, review_status, reviewed_at, reviewed_by, paused_at, contact_email, contact_phone,
              fiscal_name, fiscal_id, fiscal_address, website, instagram_url, tiktok_url, spotify_url, credit_limit_cents,
              created_at, created_by, updated_at)
  on public.organizations to authenticated;

-- ¿Es un movimiento de comisión de servicio o la anulación de uno? (sin RLS, para usarlo dentro de la política).
create or replace function public.org_tx_is_service_fee(p_kind text, p_reversal_of uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select p_kind = 'fee' or (p_reversal_of is not null and exists (select 1 from public.org_transactions o where o.id = p_reversal_of and o.kind = 'fee'))
$$;
revoke all on function public.org_tx_is_service_fee(text, uuid) from public, anon;
grant execute on function public.org_tx_is_service_fee(text, uuid) to authenticated, service_role;

drop policy if exists "org tx: members or admin read" on public.org_transactions;
create policy "org tx: members or admin read" on public.org_transactions for select to authenticated
  using ((select public.is_admin()) or (org_id in (select public.my_org_ids()) and not public.org_tx_is_service_fee(kind, reversal_of)));

-- ---------- 2. Contabilidad: anulaciones en su propio mes ----------
create or replace function public.admin_accounting_summary(p_from date, p_to date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_from timestamptz; v_to timestamptz; r jsonb;
begin
  if not (public.is_service() or public.is_admin()) then raise exception 'Sin permiso.' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_to < p_from then raise exception 'Rango de fechas no válido.'; end if;
  v_from := (p_from::timestamp at time zone 'Europe/Madrid');
  v_to := ((p_to + 1)::timestamp at time zone 'Europe/Madrid');
  with tx as (
    -- Cada movimiento en su mes. Una anulación cuenta como el tipo del movimiento que anula, con su propio signo
    -- (su importe ya es el contrario) y, en los cargos, restando el sobreprecio del cargo anulado.
    select to_char(t.created_at at time zone 'Europe/Madrid', 'YYYY-MM') as m,
           coalesce(o.kind, t.kind) as k,
           t.amount_cents,
           case when o.id is null then coalesce(t.margin_cents, 0) else -coalesce(o.margin_cents, 0) end as margin
    from public.org_transactions t
    left join public.org_transactions o on o.id = t.reversal_of
    where t.created_at >= v_from and t.created_at < v_to
  ),
  tx_m as (
    select m,
      coalesce(sum(amount_cents) filter (where k = 'deposit'), 0) as deposits,
      coalesce(sum(-amount_cents) filter (where k = 'refund'), 0) as refunds,
      coalesce(sum(-amount_cents) filter (where k = 'fee'), 0) as service,
      coalesce(sum(margin) filter (where k = 'charge'), 0) as margin,
      coalesce(sum(-amount_cents) filter (where k = 'service_fee'), 0) as service_fees
    from tx group by m
  ),
  po_m as (
    select to_char(paid_at at time zone 'Europe/Madrid', 'YYYY-MM') as m,
      coalesce(sum(fee_cents), 0) as payout_fees, coalesce(sum(net_cents), 0) as creators_paid
    from public.payouts where status = 'paid' and paid_at >= v_from and paid_at < v_to group by 1
  ),
  er_m as (
    select to_char(created_at at time zone 'Europe/Madrid', 'YYYY-MM') as m,
      coalesce(sum(amount_cents) filter (where kind = 'referral' or kind = 'adjustment' or (kind = 'bonus' and coalesce(cost_bearer, 'viralizamos') = 'viralizamos')), 0) as ritmya_costs
    from public.earnings where status <> 'cancelled' and created_at >= v_from and created_at < v_to group by 1
  ),
  ma_m as (
    select to_char(entry_date, 'YYYY-MM') as m,
      coalesce(sum(amount_cents) filter (where kind = 'income'), 0) as manual_income,
      coalesce(sum(amount_cents) filter (where kind = 'expense'), 0) as manual_expense
    from public.accounting_entries where voided_at is null and entry_date between p_from and p_to group by 1
  ),
  months as (
    select to_char(d, 'YYYY-MM') as m from generate_series(date_trunc('month', p_from), date_trunc('month', p_to), interval '1 month') d
  ),
  rows as (
    select mo.m,
      coalesce(t.deposits, 0) as deposits, coalesce(t.refunds, 0) as refunds, coalesce(t.service, 0) as service,
      coalesce(t.margin, 0) as margin, coalesce(t.service_fees, 0) as service_fees,
      coalesce(p.payout_fees, 0) as payout_fees, coalesce(p.creators_paid, 0) as creators_paid,
      coalesce(e.ritmya_costs, 0) as ritmya_costs,
      coalesce(a.manual_income, 0) as manual_income, coalesce(a.manual_expense, 0) as manual_expense
    from months mo
    left join tx_m t on t.m = mo.m left join po_m p on p.m = mo.m left join er_m e on e.m = mo.m left join ma_m a on a.m = mo.m
  )
  select jsonb_build_object(
    'months', coalesce(jsonb_agg(jsonb_build_object(
      'month', m, 'deposits', deposits, 'refunds', refunds, 'service', service, 'margin', margin, 'service_fees', service_fees,
      'payout_fees', payout_fees, 'creators_paid', creators_paid, 'ritmya_costs', ritmya_costs,
      'manual_income', manual_income, 'manual_expense', manual_expense,
      'result', service + margin + service_fees + payout_fees + manual_income - ritmya_costs - manual_expense) order by m), '[]'::jsonb),
    'orgs_balance', (select coalesce(sum(amount_cents), 0) from public.org_transactions),
    'creators_owed', (select coalesce(sum(amount_cents), 0) from public.earnings where status in ('pending', 'available')),
    'payouts_open', (select coalesce(sum(net_cents), 0) from public.payouts where status in ('requested', 'invoice_received'))
  ) into r from rows;
  return r;
end $$;
revoke execute on function public.admin_accounting_summary(date, date) from public, anon, authenticated;
grant execute on function public.admin_accounting_summary(date, date) to service_role;
