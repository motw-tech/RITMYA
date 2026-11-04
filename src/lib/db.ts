import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Json } from "@/lib/database.types";

/**
 * Utilidades de base de datos para el servidor: mensajes de error legibles, registro de actividad y
 * trazas de errores de escrituras secundarias (que antes se ignoraban en silencio).
 */

type DbError = { code?: string; message: string; details?: string | null; hint?: string | null } | null | undefined;

/** Deja constancia en los logs del servidor (Vercel) de un fallo que no se enseña al usuario. */
export function reportError(context: string, error: unknown, extra?: Record<string, unknown>) {
  const e = error as DbError;
  console.error(`[viralizamos] ${context}`, { message: e?.message ?? String(error), code: e?.code, details: e?.details, hint: e?.hint, ...extra });
}

/**
 * Mensaje para el usuario a partir de un error de PostgREST/Postgres. Las funciones RPC lanzan sus errores ya en
 * español (código P0001); el resto se traduce por código.
 */
export function dbErrorMessage(error: DbError, fallback = "No se ha podido guardar. Inténtalo de nuevo."): string {
  if (!error) return fallback;
  switch (error.code) {
    case "P0001":
      return error.message;
    case "23505":
      return "Ya existe un registro igual (posible doble envío). Recarga la página para ver el estado actual.";
    case "23503":
      return "No se puede: tiene movimientos, cobros, vídeos o facturas asociados que hay que conservar.";
    case "23514":
      return "Los importes o datos no son válidos (por ejemplo, un signo o un porcentaje fuera de rango).";
    case "42501":
      return "No tienes permiso para hacer esto.";
    default:
      reportError("db", error);
      return fallback;
  }
}

/**
 * Registro de actividad (auditoría): la ÚNICA escritura en activity_log desde el servidor (#345; una regla de
 * ESLint lo impide en el resto). Si falla, no rompe la acción, pero queda en los logs del servidor y devuelve
 * false: las acciones más sensibles (enlaces de acceso, «ver como») no siguen sin rastro.
 */
export async function logActivity(actorId: string | null, action: string, objectType: string, objectId: string, details?: Record<string, unknown> | null): Promise<boolean> {
  const admin = createAdminClient();
  const { error } = await admin.from("activity_log").insert({ actor_id: actorId, action, object_type: objectType, object_id: objectId, details: (details ?? null) as Json });
  if (error) reportError(`activity_log ${action}`, error, { objectType, objectId });
  return !error;
}

/** Convierte un objeto de la app (interfaces con opcionales) en Json para columnas jsonb, sin `as never`. */
export function toJson(value: unknown): Json {
  return JSON.parse(JSON.stringify(value ?? null)) as Json;
}

/** Comprueba el resultado de una escritura secundaria: si falla, lo registra y devuelve false. */
export function checked(context: string, res: { error: DbError }): boolean {
  if (res.error) {
    reportError(context, res.error);
    return false;
  }
  return true;
}
