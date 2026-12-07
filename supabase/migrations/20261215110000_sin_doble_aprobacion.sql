-- AD9 (PDF de Joan): «Quitar la doble aprobación de pagos y dejar registro. Quitar la opción de doble aprobación.»
-- Cada pago, ajuste o devolución lo hace un solo admin y queda en Actividad con quién y cuándo (payouts.paid_by y
-- paid_at en el cobro). Se quita el umbral (config admin.security) y se cierran las peticiones de dinero que
-- esperaban a otra persona: quien las pidió las vuelve a hacer directamente. Siguen las de permisos (darse permisos
-- a uno mismo lo aprueba otra persona con «Gestionar admins», S3-1) y la tabla money_approvals con su historial.

delete from public.config where key in ('admin.security', 'draft.admin.security');

update public.money_approvals
   set status = 'cancelled',
       decided_at = now(),
       decision_note = 'Doble aprobación quitada (AD9): vuelve a hacerlo directamente; queda en Actividad.'
 where status = 'pending'
   and kind not in ('admin_permissions');
