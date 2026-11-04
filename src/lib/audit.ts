import "server-only";
import { logActivity } from "@/lib/db";

/**
 * Registro de actividad del admin con lo necesario para reconstruir qué pasó (#158, #190):
 * - en las actualizaciones, qué cambió (antes → después);
 * - en los borrados, una copia mínima de lo borrado (nombre, email, importes…).
 * Escribe en activity_log mediante `logActivity` (src/lib/db.ts), la única implementación del registro.
 */

import { changes } from "@/lib/audit-diff";
export { changes, type Changes } from "@/lib/audit-diff";

export interface AuditDetails {
  /** Estado anterior y nuevo: se guarda solo lo que cambia, en `changes`. */
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown>;
  /** Copia de lo que se borra (para poder saber qué era). */
  snapshot?: Record<string, unknown> | null;
  /** Creador relacionado (para el historial de su ficha aunque el objeto sea otro). */
  creator_id?: string;
  [key: string]: unknown;
}

/** Devuelve false si no se ha podido registrar (ya queda en los logs del servidor). */
export async function audit(actorId: string | null, action: string, objectType: string, objectId: string, details: AuditDetails = {}): Promise<boolean> {
  const { before, after, ...rest } = details;
  const out: Record<string, unknown> = { ...rest };
  if (after) {
    const c = changes(before, after);
    out.changes = c;
  }
  return logActivity(actorId, action, objectType, objectId, Object.keys(out).length ? out : undefined);
}
