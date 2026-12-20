import "server-only";
import { revalidatePath, updateTag } from "next/cache";
import { CONFIG_TAG } from "@/lib/config";
import { createAdminClient } from "@/lib/supabase/admin";
import { audit } from "@/lib/audit";
import { dbErrorMessage } from "@/lib/db";
import { madridYmd } from "@/lib/dates";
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
  /**
   * Campos que salen en los términos (variables de /legal: comisiones, mínimo de cobro…). Si alguno cambia, se publica
   * una versión nueva de los textos legales y se vuelve a pedir la aceptación a creadores y artistas.
   */
  legalFields?: string[];
  /** Valores con los que se mostraban los términos antes del primer guardado (LEG-04): el primer guardado se compara con ellos. */
  legalDefaults?: Record<string, unknown>;
}

/** Versión (updated_at) de una clave para el bloqueo optimista de los formularios (null = no existe todavía). */
export async function configVersion(key: string): Promise<string | null> {
  const { data, error } = await createAdminClient().from("config").select("updated_at").eq("key", key).maybeSingle();
  if (error) throw new Error(`No se pudo leer la versión de ${key}: ${error.message}`);
  return data?.updated_at ?? null;
}

export async function saveConfig(key: string, value: unknown, actorId: string, opts: SaveConfigOptions = {}): Promise<{ ok: boolean; error?: string; updatedAt?: string; termsBumped?: boolean }> {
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
  // LEG-04: en el primer guardado los términos mostraban los valores por defecto: se compara con ellos (antes no se
  // publicaba versión nueva aunque cambiaran las cifras).
  const base = before ? prev : (opts.legalDefaults ?? null);
  const legalChanged = base ? (opts.legalFields ?? []).filter((f) => JSON.stringify(base[f] ?? null) !== JSON.stringify(next[f] ?? null)) : [];
  const termsBumped = legalChanged.length > 0 && (await bumpLegalVersion(actorId, key, legalChanged));
  return { ok: true, updatedAt: now, termsBumped };
}

/**
 * Publica una versión nueva de los textos legales sin cambiar su contenido: nueva fecha de «Última actualización» y
 * nueva versión exacta (terms-version.ts), así que requireRole vuelve a pedir la aceptación de los términos. Se usa
 * cuando cambian cifras que aparecen en ellos (comisiones, mínimo de cobro). El borrador de Legal, si lo hay, no se
 * toca. false si no se ha podido (se registra el fallo; el cambio de parámetros ya está guardado).
 */
async function bumpLegalVersion(actorId: string, sourceKey: string, fields: string[]): Promise<boolean> {
  const admin = createAdminClient();
  for (let attempt = 0; attempt < 3; attempt++) {
    const { data: row, error } = await admin.from("config").select("value, updated_at").eq("key", "public.legal").maybeSingle();
    if (error) break;
    const stamp = new Date().toISOString();
    const base = row?.value && typeof row.value === "object" && !Array.isArray(row.value) ? (row.value as Record<string, Json>) : {};
    const value = { ...base, updated_at: madridYmd(stamp), version: stamp } as Json;
    const write = row
      ? await admin.from("config").update({ value, updated_at: stamp }).eq("key", "public.legal").eq("updated_at", row.updated_at).select("key")
      : await admin.from("config").insert({ key: "public.legal", value, description: "Legal", updated_at: stamp }).select("key");
    if (write.error && write.error.code !== "23505") break;
    if (!write.error && write.data?.length) {
      await audit(actorId, "config.update", "config", "public.legal", { before: base, after: value as Record<string, Json>, reason: `Nueva versión de los términos por el cambio de ${sourceKey}: ${fields.join(", ")}` });
      updateTag(CONFIG_TAG);
      revalidatePath("/", "layout");
      return true;
    }
  }
  console.error("[config] no se pudo publicar la nueva versión de los textos legales tras cambiar", sourceKey);
  return false;
}
