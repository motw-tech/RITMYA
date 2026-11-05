import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { MinimumResult, MinimumStatus } from "@/lib/creator/minimum";

export interface MinimumRow extends MinimumResult {
  /** Aprobado saltándose el mínimo (fecha de la excepción registrada). */
  overrideAt: string | null;
}

/**
 * Estado del mínimo para entrar de varios creadores, con la función SQL creator_minimum_status: es la comprobación
 * que vale para enviar el perfil a revisión y para aprobarlo. Lanza si la base de datos falla (nunca se da por bueno).
 */
export async function minimumStatusOf(creatorIds: string[]): Promise<Map<string, MinimumRow>> {
  const out = new Map<string, MinimumRow>();
  const ids = [...new Set(creatorIds)];
  if (!ids.length) return out;
  const { data, error } = await createAdminClient().rpc("creator_minimum_status", { p_creators: ids });
  if (error) throw new Error(`No se pudo comprobar el mínimo para entrar: ${error.message}`);
  for (const r of data ?? []) {
    const min = { min_followers: r.min_followers, min_avg_views: r.min_avg_views };
    const read = r.status === "ok" || r.status === "below";
    out.set(r.creator_id, {
      status: r.status as MinimumStatus,
      handle: r.handle,
      followers: read ? r.followers : null,
      medianViews: read ? r.median_views : null,
      missingFollowers: read && r.followers != null ? Math.max(0, min.min_followers - r.followers) : null,
      missingViews: read && r.median_views != null ? Math.max(0, min.min_avg_views - r.median_views) : null,
      min,
      overrideAt: r.override_at,
    });
  }
  return out;
}

/** Estado de un creador (lanza si falla la lectura o no existe). */
export async function minimumStatusFor(creatorId: string): Promise<MinimumRow> {
  const r = (await minimumStatusOf([creatorId])).get(creatorId);
  if (!r) throw new Error("No se encontró la ficha de creador.");
  return r;
}
