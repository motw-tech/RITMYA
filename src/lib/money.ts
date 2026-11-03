import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { Earning, Payout } from "@/lib/database.types";

export interface MoneySummary {
  generated_cents: number; // todo lo generado (sin cancelados)
  available_cents: number; // listo para pedir cobro
  pending_cents: number; // aún no disponible (bonus a 30 días, vídeos sin aprobar…)
  paid_cents: number;
  requested_cents: number; // en cobros solicitados y no pagados
}

export async function getMyEarnings(userId: string): Promise<{ earnings: Earning[]; payouts: Payout[]; summary: MoneySummary }> {
  const supabase = await createClient();
  const [{ data: earnings }, { data: payouts }] = await Promise.all([
    supabase.from("earnings").select("*").eq("creator_id", userId).order("created_at", { ascending: false }),
    supabase.from("payouts").select("*").eq("creator_id", userId).order("requested_at", { ascending: false }),
  ]);
  const es = earnings ?? [];
  const ps = payouts ?? [];
  const sum = (xs: Earning[]) => xs.reduce((a, e) => a + e.amount_cents, 0);
  const live = es.filter((e) => e.status !== "cancelled");
  const summary: MoneySummary = {
    generated_cents: sum(live),
    available_cents: sum(live.filter((e) => e.status === "available" && !e.payout_id)),
    pending_cents: sum(live.filter((e) => e.status === "pending")),
    paid_cents: sum(live.filter((e) => e.status === "paid")),
    requested_cents: ps.filter((p) => p.status === "requested" || p.status === "invoice_received").reduce((a, p) => a + (p.net_cents ?? p.amount_cents), 0),
  };
  return { earnings: es, payouts: ps, summary };
}

export interface SoundRow {
  sound: string;
  campaign: string;
  videos: number;
  fixed_cents: number;
  bonus_cents: number;
}

/** Ganancias agrupadas por sound: precio fijo de los vídeos + bonus. */
export function bySound(earnings: Earning[]): SoundRow[] {
  const map = new Map<string, SoundRow>();
  for (const e of earnings) {
    if (e.status === "cancelled" || (e.kind !== "video" && e.kind !== "bonus")) continue;
    const key = e.sound || e.campaign_name || "Sin sound";
    const row = map.get(key) ?? { sound: e.sound || "—", campaign: e.campaign_name || "—", videos: 0, fixed_cents: 0, bonus_cents: 0 };
    if (e.kind === "video") {
      row.videos += 1;
      row.fixed_cents += e.amount_cents;
    } else row.bonus_cents += e.amount_cents;
    map.set(key, row);
  }
  return [...map.values()].sort((a, b) => b.fixed_cents + b.bonus_cents - (a.fixed_cents + a.bonus_cents));
}

export const earningKindLabel: Record<Earning["kind"], string> = { video: "Vídeo aprobado", bonus: "Bonus por views", referral: "Referido", adjustment: "Ajuste" };
export const earningStatusLabel: Record<Earning["status"], string> = { pending: "Pendiente", available: "Disponible", paid: "Pagado", cancelled: "Cancelado" };
export const payoutStatusLabel: Record<Payout["status"], string> = { requested: "Esperando tu factura", invoice_received: "Factura recibida · en proceso", paid: "Pagado", rejected: "Rechazado" };
