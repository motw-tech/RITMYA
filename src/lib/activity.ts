import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { must } from "@/lib/must";
import { madridDayEndIso, madridDayStartIso } from "@/lib/dates";
import type { ActivityLog } from "@/lib/database.types";

/**
 * Lectura del registro de actividad (#180): listado general con filtros y bloque «Historial» de cada ficha.
 */

/** Descripción legible de una acción del registro («creator.approved» → «Creador aprobado»). */
const LABELS: [RegExp, string][] = [
  [/^creator\.approved$/, "Creador aprobado"],
  [/^creator\.changes$/, "Cambios pedidos al creador"],
  [/^creator\.rejected$/, "Creador rechazado"],
  [/^creator\.suspended$/, "Perfil oculto a artistas"],
  [/^creator\.pending$/, "Creador vuelto a pendiente"],
  [/^creator\.update$/, "Ficha del creador editada"],
  [/^creator\.email_changed$/, "Email del creador cambiado"],
  [/^creator\.create_manual$/, "Alta manual de creador"],
  [/^creator\.(delete|delete_snapshot)$/, "Creador dado de baja"],
  [/^creator\.anonymized$/, "Creador anonimizado"],
  [/^creator\.account_update$/, "Cuenta social editada"],
  [/^creator\.account_delete$/, "Cuenta social quitada"],
  [/^creator\.refresh_metrics$/, "Cifras releídas con Apify"],
  [/^creator\.(fiscal|resubmit)$/, "Cambio hecho por el creador"],
  [/^account\.suspended$/, "Acceso bloqueado"],
  [/^account\.active$/, "Acceso desbloqueado"],
  [/^account\.linked$/, "Cuenta vinculada"],
  [/^account\.rejected$/, "Vinculación rechazada"],
  [/^account\.pending$/, "Vinculación retirada"],
  [/^account\.link_requested$/, "Vinculación pedida"],
  [/^auth\.access_link_generated$/, "Enlace de acceso generado"],
  [/^admin\.view_as_access$/, "Vista «ver como»"],
  [/^admin\.private_file$/, "Documento privado consultado"],
  [/^admin\.permissions$/, "Permisos de admin cambiados"],
  [/^stats\./, "Estadísticas revisadas"],
  [/^payout\.requested$/, "Cobro pedido"],
  [/^payout\.invoice/, "Factura del cobro subida"],
  [/^payout\.paid$/, "Cobro pagado"],
  [/^payout\.rejected$/, "Cobro rechazado"],
  [/^payout\./, "Cobro actualizado"],
  [/^earning\.add$/, "Movimiento añadido"],
  [/^earning\.cancelled$/, "Movimiento cancelado"],
  [/^earning\./, "Movimiento actualizado"],
  [/^money\.approval/, "Aprobación de dinero"],
  [/^strike\./, "Aviso o penalización"],
  [/^org\.create$/, "Organización creada"],
  [/^org\.update$/, "Organización editada"],
  [/^org\.delete$/, "Organización borrada"],
  [/^org\.invite$/, "Persona invitada al equipo"],
  [/^org\.member_removed$/, "Persona quitada del equipo"],
  [/^org\.tx_reversed$/, "Movimiento de la organización anulado"],
  [/^org\.tx_/, "Movimiento de la organización"],
  [/^org\.invoice/, "Factura a la organización"],
  [/^campaign\.create$/, "Campaña creada"],
  [/^campaign\.update$/, "Campaña editada"],
  [/^campaign\.delete$/, "Campaña borrada"],
  [/^campaign\.duplicate$/, "Campaña duplicada"],
  [/^campaign\.status$/, "Estado de la campaña cambiado"],
  [/^campaign\./, "Campaña"],
  [/^application\./, "Propuesta de creador"],
  [/^video\./, "Vídeo de campaña"],
  [/^config\./, "Configuración cambiada"],
  [/^contact\./, "Mensaje de contacto"],
  [/^email\./, "Correo"],
];

export function describeAction(action: string): string {
  return LABELS.find(([re]) => re.test(action))?.[1] ?? action;
}

export const OBJECT_TYPES: [string, string][] = [
  ["creator", "Creador"],
  ["organization", "Organización"],
  ["campaign", "Campaña"],
  ["payout", "Cobro"],
  ["earning", "Movimiento"],
  ["creator_account", "Cuenta social"],
  ["stats_upload", "Estadísticas"],
  ["config", "Configuración"],
  ["contact_message", "Mensaje"],
  ["profile", "Usuario"],
  ["money_approval", "Aprobación"],
];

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
  if (f.action) q = q.like("action", `${f.action.replace(/[%_]/g, "")}%`);
  if (f.type) q = q.eq("object_type", f.type);
  if (f.creatorId) q = q.or(`object_id.eq.${f.creatorId},details->>creator_id.eq.${f.creatorId}`);
  else if (f.object) q = q.eq("object_id", f.object);
  // «Desde» y «hasta» son días en hora de Madrid (con su desfase de invierno o verano), no en UTC (#323).
  if (f.from && /^\d{4}-\d{2}-\d{2}$/.test(f.from)) q = q.gte("created_at", madridDayStartIso(f.from));
  if (f.to && /^\d{4}-\d{2}-\d{2}$/.test(f.to)) q = q.lt("created_at", madridDayEndIso(f.to));
  const res = await q;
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
