import { hasPermission, type AdminPermission } from "@/lib/admin-permissions";
import type { MoneyApprovalKind } from "@/lib/database.types";

/**
 * Reglas puras de los controles del admin (#325): permisos de aprobación, doble aprobación y gestión de admins.
 * Sin "server-only" ni base de datos, para poder probarlas con Vitest (src/lib/admin-rules.test.ts); las usan
 * money-ops.ts y las acciones de «Admins y permisos».
 */

type AdminProfile = { role: string; admin_permissions?: string[] | null };

/** Permiso que necesita quien aprueba cada tipo de petición (el mismo que hace falta para pedirla). */
export const APPROVAL_PERMISSION: Record<MoneyApprovalKind, AdminPermission> = {
  payout_paid: "money.pay",
  payout_batch_confirm: "money.pay",
  payout_adyen: "money.pay",
  earning: "money.adjust",
  org_transaction: "money.adjust",
  org_tx_reverse: "money.adjust",
  earning_status: "money.adjust",
  org_credit: "money.adjust",
  dual_approval_config: "admins.manage",
  strike_penalty: "money.adjust",
  payout_batch_cancel: "money.pay",
  payout_return: "money.pay",
};

/** ¿Hace falta la aprobación de otra persona? Cuenta el importe en valor absoluto (un ajuste de −5.000 € también). */
export function needsDualApproval(thresholdCents: number | null, amountCents: number): boolean {
  return thresholdCents != null && Math.abs(amountCents) > thresholdCents;
}

/**
 * Por qué no puede aprobar (o rechazar) esta persona la petición; null = puede. La propia petición nunca: tiene
 * que decidirla otra persona del equipo con el permiso de ese tipo de operación.
 */
export function approvalBlocker(row: { status: string; requested_by: string; kind: MoneyApprovalKind }, approver: { userId: string; profile: AdminProfile }): string | null {
  if (row.status !== "pending") return "Esa petición ya no está pendiente.";
  if (row.requested_by === approver.userId) return "No puedes aprobar tu propia petición: tiene que hacerlo otra persona del equipo.";
  if (!hasPermission(approver.profile, APPROVAL_PERMISSION[row.kind])) return "No tienes permiso para aprobar este tipo de operación.";
  return null;
}

/** Solo quien la pidió puede retirar su petición, y solo mientras está pendiente. */
export function cancelBlocker(row: { status: string; requested_by: string }, userId: string): string | null {
  if (row.status !== "pending") return "Esa petición ya no está pendiente.";
  if (row.requested_by !== userId) return "Solo quien la pidió puede retirarla. Si no estás de acuerdo, recházala.";
  return null;
}

type AdminRow = { id: string; admin_permissions: string[] | null };

const permsOf = (a: AdminRow, targetId: string, next: string[] | null) => (a.id === targetId ? next : a.admin_permissions);
const grants = (perms: string[] | null, perm: AdminPermission) => perms == null || perms.includes(perm);

/**
 * Cambiar los permisos de `targetId` a `next` no puede dejar a nadie con «Gestionar admins» (`admins` = admins
 * activos). Con la doble aprobación activa, tampoco puede dejar menos de dos personas que puedan aprobar pagos o
 * movimientos: lo que pase del umbral quedaría pendiente para siempre.
 */
export function permissionsChangeError(admins: AdminRow[], targetId: string, next: string[] | null, dualApprovalOn: boolean): string | null {
  if (!admins.some((a) => a.id === targetId)) return "Ese usuario no es un admin activo.";
  if (!admins.some((a) => grants(permsOf(a, targetId, next), "admins.manage"))) return "Tiene que quedar al menos un admin con «Gestionar admins».";
  if (dualApprovalOn) return dualApprovalTeamError(admins.map((a) => ({ id: a.id, admin_permissions: permsOf(a, targetId, next) })));
  return null;
}

/**
 * La doble aprobación necesita al menos dos admins activos con «Pagar cobros» y dos con «Mover dinero»: si no,
 * nadie distinto del solicitante podría aprobar (#319).
 */
export function dualApprovalTeamError(admins: AdminRow[]): string | null {
  const pay = admins.filter((a) => grants(a.admin_permissions, "money.pay")).length;
  const adjust = admins.filter((a) => grants(a.admin_permissions, "money.adjust")).length;
  if (pay < 2 || adjust < 2) {
    return `La doble aprobación necesita al menos dos admins activos con «Pagar cobros» y dos con «Mover dinero» (ahora hay ${pay} y ${adjust}): si no, nadie podría aprobar lo que pida el otro. Da esos permisos a otra persona antes.`;
  }
  return null;
}

/** Desactivar la doble aprobación o subir el umbral relaja el control: lo tiene que aprobar otra persona (#319). */
export function dualApprovalChangeNeedsApproval(currentCents: number | null, nextCents: number | null): boolean {
  if (currentCents == null) return false;
  return nextCents == null || nextCents > currentCents;
}
