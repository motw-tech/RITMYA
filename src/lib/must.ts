import "server-only";
import { reportError } from "@/lib/db";

/**
 * Resultado de una lectura de Supabase que no puede fallar en silencio (#171): si trae `error`, lanza (la página
 * muestra su error.tsx en lugar de un «no hay nada» engañoso). Úsalo en las páginas del admin:
 *   const creators = must(await admin.from("creators").select("*"), "creadores");
 */
export class DataError extends Error {
  constructor(context: string, message: string) {
    super(`No se han podido leer los datos (${context}): ${message}`);
    this.name = "DataError";
  }
}

export function must<T>(res: { data: T | null; error: { message: string; code?: string } | null }, context: string): T {
  if (res.error) {
    reportError(`lectura: ${context}`, res.error);
    throw new DataError(context, res.error.message);
  }
  return res.data as T;
}

/** Igual que `must` para consultas con `count`. Devuelve filas y total. */
export function mustCount<T>(res: { data: T[] | null; error: { message: string; code?: string } | null; count: number | null }, context: string): { rows: T[]; count: number } {
  const rows = must(res, context) ?? [];
  return { rows, count: res.count ?? rows.length };
}
