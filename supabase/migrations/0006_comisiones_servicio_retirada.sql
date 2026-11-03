-- Nuevo modelo de comisiones:
--  · Al artista: % de servicio sobre cada ingreso (se fija en la organización). Las campañas van limpias.
--  · Al creador: % de gestión al retirar su dinero (config.commissions.creator_withdraw_pct).
--  · Las campañas dejan de llevar comisión por vídeo (platform_pct / creator_pct = 0).

alter table public.organizations add column if not exists service_pct numeric(5,2) not null default 20;

-- Movimiento de "servicio" en la cuenta de la organización
alter table public.org_transactions drop constraint if exists org_transactions_kind_check;
alter table public.org_transactions add constraint org_transactions_kind_check
  check (kind in ('deposit', 'fee', 'charge', 'refund', 'adjustment'));
alter table public.org_transactions add column if not exists parent_id uuid references public.org_transactions(id) on delete set null;

-- Cobros del creador: bruto reservado, comisión y neto a pagar
alter table public.payouts add column if not exists fee_pct numeric(5,2) not null default 0;
alter table public.payouts add column if not exists fee_cents integer not null default 0;
alter table public.payouts add column if not exists net_cents integer;
update public.payouts set net_cents = amount_cents - fee_cents where net_cents is null;

-- Campañas: la bolsa pasa a ser neta (lo que va a creadores); se migra lo que ya veían los creadores.
update public.campaigns
  set budget_cents = round(budget_cents * (1 - platform_pct / 100.0))
  where budget_cents is not null and platform_pct > 0;
update public.campaigns set platform_pct = 0, creator_pct = 0 where platform_pct <> 0 or creator_pct <> 0;
alter table public.campaigns alter column platform_pct set default 0;
alter table public.campaigns alter column creator_pct set default 0;
