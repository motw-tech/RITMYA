import { ALL_PERMISSIONS, hasPermission, type AdminPermission } from "@/lib/admin-permissions";
import type { MoneyApprovalKind } from "@/lib/database.types";

/**
 * Reglas puras de los controles del admin (#325): permisos de aprobación y gestión de admins. La doble
 * aprobación de pagos y ajustes se quitó (AD9, PDF de Joan): cada operación la hace un admin y queda en Actividad.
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
  admin_permissions: "admins.manage",
  admin_revoke: "admins.manage",
};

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

/** Cambiar los permisos de `targetId` a `next` no puede dejar a nadie con «Gestionar admins» (`admins` = admins activos). */
export function permissionsChangeError(admins: AdminRow[], targetId: string, next: string[] | null): string | null {
  if (!admins.some((a) => a.id === targetId)) return "Ese usuario no es un admin activo.";
  if (!admins.some((a) => grants(permsOf(a, targetId, next), "admins.manage"))) return "Tiene que quedar al menos un admin con «Gestionar admins».";
  return null;
}

/**
 * ¿Necesita este cambio de permisos la aprobación de otra persona con «Gestionar admins»? (S3-1) Solo «self_grant»:
 * darse a uno mismo algún permiso que no tenía (también pasar a «todos»). null = se aplica directamente.
 */
export function permissionsChangeApproval(actorId: string, targetId: string, before: string[] | null, next: string[] | null): "self_grant" | null {
  if (actorId !== targetId) return null;
  const gains = (before != null && next == null) || ALL_PERMISSIONS.some((p) => grants(next, p) && !grants(before, p));
  return gains ? "self_grant" : null;
}

/**
 * SEC-3: con «Gestionar admins» solo se dan permisos que uno ya tiene (también «todos»), y a un admin con todos los
 * permisos solo lo degrada o lo revoca otro que también los tenga todos. Así dos admins parciales no se los suben entre sí.
 */
export function grantBeyondOwnError(actorPerms: string[] | null, before: string[] | null, next: string[] | null): string | null {
  if (actorPerms == null) return null;
  if (next == null && before != null) return "Solo un admin con todos los permisos puede dar «todos los permisos».";
  const extra = ALL_PERMISSIONS.filter((p) => grants(next, p) && !grants(before, p) && !grants(actorPerms, p));
  return extra.length ? "Solo puedes dar permisos que tú tienes." : null;
}

/** SEC-3: degradar o revocar a un admin con todos los permisos exige tenerlos todos. */
export function fullAdminChangeError(actorPerms: string[] | null, targetBefore: string[] | null, next: string[] | null | "revoke"): string | null {
  if (actorPerms == null || targetBefore != null || next === null) return null;
  return next === "revoke" ? "Solo un admin con todos los permisos puede revocar a otro que los tiene todos." : "Solo un admin con todos los permisos puede quitárselos a otro que los tiene todos.";
}

/** Quién puede aprobar un cambio de permisos: otro admin activo con «Gestionar admins» (nunca quien lo pide). */
export function permissionApprovers(admins: AdminRow[], actorId: string): AdminRow[] {
  return admins.filter((a) => a.id !== actorId && grants(a.admin_permissions, "admins.manage"));
}

/**
 * Revocar a un admin (quitarle el rol): no a uno mismo, no a quien no es admin activo y sin dejar la plataforma sin
 * nadie con «Gestionar admins».
 */
export function revokeAdminError(admins: AdminRow[], actorId: string, targetId: string): string | null {
  if (actorId === targetId) return "No puedes revocarte a ti mismo: pídeselo a otra persona con «Gestionar admins».";
  if (!admins.some((a) => a.id === targetId)) return "Ese usuario no es un admin activo.";
  const rest = admins.filter((a) => a.id !== targetId);
  if (!rest.some((a) => grants(a.admin_permissions, "admins.manage"))) return "Tiene que quedar al menos un admin con «Gestionar admins».";
  return null;
}
