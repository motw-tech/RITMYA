"use server";
import { requireRole } from "@/lib/auth";
import { saveConfig } from "@/lib/config-write";
import { permissionError } from "@/lib/admin-permissions";
import { parseCreatorMinimum } from "@/lib/creator/minimum";
import type { SaveResult } from "./actions";

/**
 * Mínimo para entrar como creador (TikTok): seguidores y mediana de views. Lo leen el alta del creador, la revisión
 * del admin (creator_minimum_status) y la web pública (/creadores y la FAQ con {minimo_seguidores} y {minimo_views}).
 * No sale en los términos: cambiarlo no publica una versión nueva de los textos legales.
 */
export async function saveCreatorMinimum(input: unknown, version: string | null): Promise<SaveResult> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "config.edit");
  if (denied) return { error: denied };
  const p = parseCreatorMinimum(input);
  if (!p.ok) return { error: "Revisa los valores marcados.", fieldErrors: p.errors };
  const r = await saveConfig("creator_minimum", p.value, s.userId, {
    expectedUpdatedAt: version,
    description: "Mínimo para entrar como creador (TikTok): seguidores y mediana de views de los últimos 30 días",
    revalidate: [["/", "page"], ["/creadores", "page"], ["/legal", "page"], ["/app/creador", "layout"], ["/app/admin/creadores", "layout"], ["/app/admin/parametros", "page"]],
  });
  return r.ok ? { ok: true, version: r.updatedAt, info: "Los creadores ya aprobados no cambian: el mínimo se comprueba al enviar el perfil y al aprobarlo." } : { error: r.error };
}
