import "server-only";
import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { audit } from "@/lib/audit";
import { dbErrorMessage } from "@/lib/db";
import type { Json } from "@/lib/database.types";

/**
 * Guardado de una clave privada de `config` (parámetros, comisiones, textos del panel…) (#190): una sola
 * implementación que registra el valor anterior y el nuevo (#158), revalida solo las rutas afectadas (#189) y,
 * si se le pasa la versión leída, rechaza guardar sobre una versión que otra persona ya ha cambiado (#174).
 */
export interface SaveConfigOptions {
  /** updated_at que tenía la clave al abrir el formulario (null = no existía). undefined = sin comprobación. */
  expectedUpdatedAt?: string | null;
  description?: string;
  /** Rutas a revalidar: [ruta, tipo]. */
  revalidate?: [string, ("layout" | "page")?][];
}

/** Versión (updated_at) de una clave para el bloqueo optimista de los formularios (null = no existe todavía). */
export async function configVersion(key: string): Promise<string | null> {
  const { data, error } = await createAdminClient().from("config").select("updated_at").eq("key", key).maybeSingle();
  if (error) throw new Error(`No se pudo leer la versión de ${key}: ${error.message}`);
  return data?.updated_at ?? null;
}

export async function saveConfig(key: string, value: unknown, actorId: string, opts: SaveConfigOptions = {}): Promise<{ ok: boolean; error?: string; updatedAt?: string }> {
  const admin = createAdminClient();
  const { data: before, error: readError } = await admin.from("config").select("value, updated_at").eq("key", key).maybeSingle();
  if (readError) return { ok: false, error: `No se ha podido leer el valor actual: ${readError.message}` };
  const stale = "Otra persona ha cambiado estos valores mientras los editabas. Recarga la página para ver los actuales antes de guardar.";
  if (opts.expectedUpdatedAt !== undefined && (before?.updated_at ?? null) !== opts.expectedUpdatedAt) return { ok: false, error: stale };

  const row = { key, value: value as Json, updated_at: new Date().toISOString(), ...(opts.description ? { description: opts.description } : {}) };
  let now = row.updated_at;
  if (before) {
    // Condicionado a la versión leída: si alguien guarda a la vez, no se pisa.
    const { data, error } = await admin.from("config").update(row).eq("key", key).eq("updated_at", before.updated_at).select("updated_at");
    if (error) return { ok: false, error: dbErrorMessage(error) };
    if (!data?.length) return { ok: false, error: stale };
    now = data[0].updated_at;
  } else {
    const { data, error } = await admin.from("config").insert(row).select("updated_at").single();
    if (error) return { ok: false, error: error.code === "23505" ? stale : dbErrorMessage(error) };
    now = data.updated_at;
  }

  const prev = before?.value && typeof before.value === "object" && !Array.isArray(before.value) ? (before.value as Record<string, unknown>) : { value: before?.value ?? null };
  const next = value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : { value };
  await audit(actorId, "config.update", "config", key, { before: prev, after: next, version_from: before?.updated_at ?? null, version_to: now });
  for (const [path, type] of opts.revalidate ?? []) revalidatePath(path, type);
  return { ok: true, updatedAt: now };
}
