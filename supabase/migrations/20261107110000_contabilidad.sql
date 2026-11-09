-- Contabilidad sencilla para los socios (reunión del 06/11/2026): por mes, lo que entra de los artistas, lo que se paga
-- a los creadores, lo que gana Ritmya (servicio, sobreprecio, gestión de cobros anticipados, cuotas de servicios) y lo
-- que le cuesta (premios y ajustes que asume, referidos), más los apuntes manuales que no pasan por la plataforma
-- (diseñador, dominio, gestoría, ingresos fuera…). Solo admins con permisos de dinero (lo comprueba la app); la tabla
-- no se lee ni escribe con la sesión de un usuario.

-- ---------- 1. Apuntes manuales ----------
create table if not exists public.accounting_entries (
  id uuid primary key default gen_random_uuid(),
  entry_date date not null,
  kind text not null check (kind in ('income', 'expense')),
  category text not null check (char_length(trim(category)) between 2 and 60),
  concept text not null check (char_length(trim(concept)) between 2 and 200),
  amount_cents bigint not null check (amount_cents > 0),
  -- Sociedad que lo cobra o lo paga: la española (artistas y autónomos) o la LLC (creadores no autónomos).
  entity text not null default 'es' check (entity in ('es', 'llc', 'other')),
  note text check (note is null or char_length(note) <= 1000),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  voided_at timestamptz,
  voided_by uuid references auth.users (id) on delete set null,
  void_reason text check (void_reason is null or char_length(void_reason) <= 500),
  constraint accounting_entries_void_reason check ((voided_at is null) = (void_reason is null))
);
create index if not exists accounting_entries_date_idx on public.accounting_entries (entry_date desc);
alter table public.accounting_entries enable row level security;
revoke all on public.accounting_entries from public, anon, authenticated;
grant all on public.accounting_entries to service_role;
comment on table public.accounting_entries is 'Apuntes de contabilidad que no pasan por la plataforma (gastos e ingresos de los socios). Se anulan, no se borran.';

-- ---------- 2. Resumen por mes ----------
-- Meses en hora de Madrid, desde p_from hasta p_to (ambos incluidos, por fecha). Todos los importes en céntimos:
--  · deposits: ingresos de las organizaciones (lo que pagaron), sin los anulados.
--  · refunds: devoluciones a organizaciones.
--  · service: servicio de Ritmya descontado en los ingresos (sin los anulados).
--  · margin: sobreprecio de los vídeos pagados (margin_cents de cargos no anulados).
--  · service_fees: cuotas fijas de servicios contratados (tipo 'service_fee', si existe).
--  · payout_fees: gestión descontada en los cobros pagados (cobro anticipado o el % antiguo).
--  · ritmya_costs: premios y bonus que asume Ritmya, ajustes a creadores y comisiones de referidos (no cancelados).
--  · creators_paid: dinero transferido a creadores (cobros pagados, neto).
--  · manual_income / manual_expense: apuntes manuales no anulados.
--  · result = service + margin + service_fees + payout_fees + manual_income − ritmya_costs − manual_expense.
create or replace function public.admin_accounting_summary(p_from date, p_to date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_from timestamptz; v_to timestamptz; r jsonb;
begin
  if not (public.is_service() or public.is_admin()) then raise exception 'Sin permiso.' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_to < p_from then raise exception 'Rango de fechas no válido.'; end if;
  v_from := (p_from::timestamp at time zone 'Europe/Madrid');
  v_to := ((p_to + 1)::timestamp at time zone 'Europe/Madrid');
  with tx as (
    select t.*, to_char(t.created_at at time zone 'Europe/Madrid', 'YYYY-MM') as m,
           exists (select 1 from public.org_transactions r where r.reversal_of = t.id) as reversed
    from public.org_transactions t
    where t.created_at >= v_from and t.created_at < v_to and t.reversal_of is null
  ),
  tx_m as (
    select m,
      coalesce(sum(amount_cents) filter (where kind = 'deposit' and not reversed), 0) as deposits,
      coalesce(sum(-amount_cents) filter (where kind = 'refund' and not reversed), 0) as refunds,
      coalesce(sum(-amount_cents) filter (where kind = 'fee' and not reversed), 0) as service,
      coalesce(sum(margin_cents) filter (where kind = 'charge' and not reversed), 0) as margin,
      coalesce(sum(-amount_cents) filter (where kind = 'service_fee' and not reversed), 0) as service_fees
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
    -- Foto de hoy (no depende del rango): dinero de clientes aún sin gastar y lo que se debe a los creadores.
    'orgs_balance', (select coalesce(sum(amount_cents), 0) from public.org_transactions),
    'creators_owed', (select coalesce(sum(amount_cents), 0) from public.earnings where status in ('pending', 'available')),
    'payouts_open', (select coalesce(sum(net_cents), 0) from public.payouts where status in ('requested', 'invoice_received'))
  ) into r from rows;
  return r;
end $$;

revoke execute on function public.admin_accounting_summary(date, date) from public, anon, authenticated;
grant execute on function public.admin_accounting_summary(date, date) to service_role;
