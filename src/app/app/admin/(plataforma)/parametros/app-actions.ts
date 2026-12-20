"use server";
import { requireRole } from "@/lib/auth";
import { saveConfig } from "@/lib/config-write";
import { permissionError } from "@/lib/admin-permissions";
import type { SaveResult } from "./actions";

/**
 * Build mínima de la app (aviso «Actualiza la app», AppUpdateNotice). Vacía = sin aviso. Se sube solo cuando la build
 * nueva ya está publicada en la App Store y en Google Play: si no, se pediría actualizar a una versión que no existe.
 */
export async function saveAppUpdate(minBuild: number | null, version: string | null): Promise<SaveResult> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "config.edit");
  if (denied) return { error: denied };
  if (minBuild !== null && (!Number.isInteger(minBuild) || minBuild < 1 || minBuild > 999)) return { error: "Revisa el número.", fieldErrors: { min_build: "Un número entero de 1 a 999, o vacío." } };
  const r = await saveConfig("app_update", { min_build: minBuild }, s.userId, {
    expectedUpdatedAt: version,
    description: "Build mínima de la app: por debajo, el panel pide actualizar",
    revalidate: [["/app/admin/parametros", "page"]],
  });
  return r.ok ? { ok: true, version: r.updatedAt, info: minBuild === null ? "Aviso desactivado." : `Las apps con una build anterior a la ${minBuild} verán el aviso.` } : { error: r.error };
}
