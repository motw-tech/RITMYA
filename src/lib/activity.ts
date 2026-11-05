import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { must } from "@/lib/must";
import { totalFromRangeError } from "@/components/app/Pagination";
import { madridDayEndIso, madridDayStartIso } from "@/lib/dates";
import type { ActivityLog } from "@/lib/database.types";

/**
 * Lectura del registro de actividad (#180): listado general con filtros y bloque «Historial» de cada ficha.
 */

export { ACTION_PREFIXES, describeAction, OBJECT_TYPES } from "@/lib/activity-labels";

export interface ActivityFilters {
  actor?: string;
  action?: string;
  type?: string;
  object?: string;
  from?: string;
  to?: string;
}

/** Entradas del registro con filtros; `creatorId` incluye las que lo mencionan en details.creator_id. */
export async function fetchActivity(f: ActivityFilters & { creatorId?: string }, range: { from: number; to: number }): Promise<{ rows: ActivityLog[]; count: number; actors: Map<string, string> }> {
  const admin = createAdminClient();
  let q = admin.from("activity_log").select("*", { count: "exact" }).order("created_at", { ascending: false }).range(range.from, range.to);
  if (f.actor) q = q.eq("actor_id", f.actor);
  // «_» y «%» son comodines de LIKE: se escapan (payout_batch. no debe casar con payoutXbatch.) (#344).
  if (f.action) q = q.like("action", `${f.action.replace(/[\\%_]/g, (m) => `\\${m}`)}%`);
  if (f.type) q = q.eq("object_type", f.type);
  if (f.creatorId) q = q.or(`object_id.eq.${f.creatorId},details->>creator_id.eq.${f.creatorId}`);
  else if (f.object) q = q.eq("object_id", f.object);
  // «Desde» y «hasta» son días en hora de Madrid (con su desfase de invierno o verano), no en UTC (#323).
  if (f.from && /^\d{4}-\d{2}-\d{2}$/.test(f.from)) q = q.gte("created_at", madridDayStartIso(f.from));
  if (f.to && /^\d{4}-\d{2}-\d{2}$/.test(f.to)) q = q.lt("created_at", madridDayEndIso(f.to));
  const res = await q;
  // Página más allá de la última: PostgREST responde 416 con el total en el detalle; se devuelve vacía con ese
  // total para que la página redirija a la última (redirectPastEnd).
  const pastEnd = totalFromRangeError(res.error);
  if (pastEnd != null) return { rows: [], count: pastEnd, actors: new Map() };
  const rows = must(res, "registro de actividad") ?? [];
  const ids = [...new Set(rows.map((r) => r.actor_id).filter((x): x is string => !!x))];
  const actors = new Map<string, string>();
  if (ids.length) {
    const { data } = await admin.from("profiles").select("id, full_name, role").in("id", ids);
    for (const p of data ?? []) actors.set(p.id, `${p.full_name || "(sin nombre)"}${p.role === "admin" ? " (admin)" : ""}`);
  }
  return { rows, count: res.count ?? rows.length, actors };
}

/** Resumen corto de los detalles (cambios antes → después, motivo, importes). */
export function summarizeDetails(details: unknown): string {
  if (!details || typeof details !== "object") return "";
  const d = details as Record<string, unknown>;
  const parts: string[] = [];
  const ch = d.changes as Record<string, { from: unknown; to: unknown }> | undefined;
  if (ch && typeof ch === "object") {
    for (const [k, v] of Object.entries(ch).slice(0, 6)) parts.push(`${k}: ${fmt(v?.from)} → ${fmt(v?.to)}`);
  }
  for (const k of ["reason", "note", "status", "from", "to", "cents", "amount_cents", "net_cents", "email", "number", "path", "mode"]) {
    if (d[k] != null && typeof d[k] !== "object") parts.push(`${k}: ${fmt(d[k])}`);
  }
  if (d.forced) parts.push("forzado por el admin");
  return parts.join(" · ").slice(0, 400);
}

const fmt = (v: unknown) => (v == null || v === "" ? "—" : typeof v === "object" ? JSON.stringify(v).slice(0, 60) : String(v).slice(0, 80));
