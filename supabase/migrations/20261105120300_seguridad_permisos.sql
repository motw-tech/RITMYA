-- =====================================================================
-- Repaso punta a punta · permisos del admin y doble aprobación (frente S3).
--  1. money_approvals.kind admite 'admin_permissions': con la doble aprobación activa, quitar a otro admin
--     «Gestionar admins», «Pagar cobros» o «Mover dinero», y darse permisos a uno mismo (siempre), queda pendiente
--     de otra persona con «Gestionar admins» (la app lo ejecuta al aprobarlo, src/lib/money-ops.ts).
--     Se copia el CHECK más reciente (20261105110100_pagos_libro.sql) entero y se añade el tipo nuevo.
-- Idempotente. Sin cambios de funciones ni de firmas.
-- =====================================================================

alter table public.money_approvals drop constraint if exists money_approvals_kind_check;
alter table public.money_approvals add constraint money_approvals_kind_check
  check (kind in ('payout_paid', 'earning', 'org_transaction', 'payout_batch_confirm', 'payout_adyen',
                  'org_tx_reverse', 'earning_status', 'org_credit', 'dual_approval_config', 'strike_penalty',
                  'payout_batch_cancel', 'payout_return', 'admin_permissions'));
