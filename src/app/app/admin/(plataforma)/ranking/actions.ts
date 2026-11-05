"use server";
import { createHash } from "node:crypto";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { audit } from "@/lib/audit";
import { dbErrorMessage } from "@/lib/db";
import { formatMoney } from "@/lib/pricing";
import { permissionError } from "@/lib/admin-permissions";
import { execAddEarning, maybeRequireApproval } from "@/lib/money-ops";
import { closedQuarterRanking } from "@/lib/ranking";
import { madridQuarter } from "@/lib/ranking-rules";
import { invalid, requiredNumber, uuid, z } from "@/lib/validation";
import type { ActionState } from "@/lib/action-state";
import { prizeDescription, quarterFromKey } from "./prize";

/**
 * Clave de idempotencia fija por trimestre, puesto, creador e intento: dos clics o dos admins no abonan dos premios.
 * El intento es el número de premios ya entregados y después cancelados: si se anula el bonus, la siguiente entrega
 * usa una clave nueva (la petición aprobada del intento anterior no la bloquea). El intento 0 es la clave de siempre.
 */
function prizeRequestId(quarterKey: string, position: number, creatorId: string, attempt: number): string {
  const h = createHash("sha256").update(`ranking-prize:${quarterKey}:${position}:${creatorId}${attempt ? `:${attempt}` : ""}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/**
 * Entrega el premio del ranking (#346): un bonus disponible para el creador, pagado por Viralizamos, con el motivo
 * «Premio ranking T3 2026 · puesto 1». Solo trimestres cerrados (con la clasificación final) y solo a quien quedó
 * en ese puesto. Exige «Mover dinero» y pasa por la doble aprobación como cualquier bonus.
 */
export async function awardRankingPrize(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "money.adjust");
  if (denied) return { error: denied };
  const p = z
    .object({ quarter: z.string().regex(/^\d{4}-Q[1-4]$/), position: requiredNumber(z.number().int().min(1).max(3)), creator_id: uuid(), amount_eur: requiredNumber(z.number().min(1, "Indica el importe.").max(10_000)) })
    .safeParse(Object.fromEntries(formData));
  if (!p.success) return invalid(p.error, { amount_eur: "Importe" });
  const q = quarterFromKey(p.data.quarter);
  if (!q || q.start.getTime() >= madridQuarter().start.getTime()) return { error: "El trimestre aún no ha terminado: el premio se entrega con la clasificación final." };
  const rows = await closedQuarterRanking(q);
  const winner = rows[p.data.position - 1];
  if (!winner || winner.creator_id !== p.data.creator_id) return { error: "Ese creador no quedó en ese puesto. Recarga la página." };
  const description = prizeDescription(q, p.data.position);
  const { data: previous, error } = await createAdminClient().from("earnings").select("id, status").eq("creator_id", winner.creator_id).eq("kind", "bonus").eq("description", description).limit(100);
  if (error) return { error: dbErrorMessage(error) };
  if (previous?.some((e) => e.status !== "cancelled")) return { error: "Este premio ya está entregado." };
  const cents = Math.round(p.data.amount_eur * 100);
  const requestId = prizeRequestId(q.key, p.data.position, winner.creator_id, previous?.length ?? 0);
  const input = { creator_id: winner.creator_id, kind: "bonus" as const, cents, campaign_id: null, cost_bearer: "viralizamos" as const, sound: null, description, status: "available" as const, request_id: requestId };
  const pending = await maybeRequireApproval(s.userId, "earning", cents, input, `${description}: ${formatMoney(cents)} a ${winner.name}`, requestId);
  const r = pending ?? (await execAddEarning(s.userId, input));
  // Solo queda «premio entregado» si se ha abonado ahora: pendiente de aprobación (lo registra la petición) o un
  // doble envío no lo es.
  if (!r.error && !pending && !r.duplicate) await audit(s.userId, "ranking.prize_awarded", "creator", winner.creator_id, { quarter: q.key, position: p.data.position, cents, points: winner.points });
  revalidatePath("/app/admin/ranking");
  // El texto dice lo que ha pasado de verdad: abonado ahora, pendiente de la doble aprobación o doble envío.
  if (r.error || r.duplicate) return r;
  if (pending) return { ok: true, info: "Premio pendiente de aprobación: supera el importe de doble aprobación y se abonará cuando otra persona del equipo lo apruebe (Bandeja → Aprobaciones de dinero)." };
  return { ...r, info: `Premio entregado. ${r.info ?? ""}`.trim() };
}
