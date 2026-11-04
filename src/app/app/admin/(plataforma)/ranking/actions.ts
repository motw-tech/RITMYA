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

/** Clave de idempotencia fija por trimestre, puesto y creador: dos clics o dos admins no abonan dos premios. */
function prizeRequestId(quarterKey: string, position: number, creatorId: string): string {
  const h = createHash("sha256").update(`ranking-prize:${quarterKey}:${position}:${creatorId}`).digest("hex");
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
  const { data: existing, error } = await createAdminClient().from("earnings").select("id").eq("creator_id", winner.creator_id).eq("kind", "bonus").eq("description", description).neq("status", "cancelled").limit(1);
  if (error) return { error: dbErrorMessage(error) };
  if (existing?.length) return { error: "Este premio ya está entregado." };
  const cents = Math.round(p.data.amount_eur * 100);
  const requestId = prizeRequestId(q.key, p.data.position, winner.creator_id);
  const input = { creator_id: winner.creator_id, kind: "bonus" as const, cents, campaign_id: null, cost_bearer: "viralizamos" as const, sound: null, description, status: "available" as const, request_id: requestId };
  const pending = await maybeRequireApproval(s.userId, "earning", cents, input, `${description}: ${formatMoney(cents)} a ${winner.name}`, requestId);
  const r = pending ?? (await execAddEarning(s.userId, input));
  if (!r.error) await audit(s.userId, "ranking.prize_awarded", "creator", winner.creator_id, { quarter: q.key, position: p.data.position, cents, points: winner.points, pending_approval: !!pending });
  revalidatePath("/app/admin/ranking");
  return r;
}
