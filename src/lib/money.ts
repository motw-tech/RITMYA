import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { formatMoney } from "@/lib/pricing";
import { reportError } from "@/lib/db";
import { createAdminClient } from "@/lib/supabase/admin";
import { fetchAll, inChunks } from "@/lib/paginate";
import { creatorShareCents } from "@/lib/economics";
import type { CreatorMoneySummary, CreatorVideoTotals, Earning, Payout } from "@/lib/database.types";

/**
 * Resumen de dinero del creador. Los totales salen de la función SQL creator_money_summary (sin tope de filas);
 * "disponible" = movimientos sin cobro asignado; "reservado" = en un cobro abierto. "Pagado" es el NETO
 * transferido (bruto − gestión), que es lo que llega a la cuenta.
 */
export interface MoneySummary {
  generated_cents: number; // todo lo generado (sin cancelados), bruto
  available_cents: number; // listo para pedir cobro (bruto, antes de la gestión)
  reserved_cents: number; // en un cobro abierto
  pending_cents: number; // aún no disponible (bonus a 30 días…)
  paid_cents: number; // neto transferido
  paid_gross_cents: number;
  requested_cents: number; // neto de los cobros abiertos
  pending_bonus_cents: number; // bonus con el objetivo alcanzado, a la espera del día 30
  bonus_possible_cents: number; // bonus reservados de vídeos que aún pueden llegar al objetivo
  in_review_cents: number; // borradores en revisión, al precio acordado
  awaiting_publication_cents: number; // aprobados que se pagan al verificar la publicación (pay_on = publication)
}

const EMPTY: CreatorMoneySummary = { generated_cents: 0, available_cents: 0, reserved_cents: 0, pending_cents: 0, paid_gross_cents: 0, paid_net_cents: 0, requested_net_cents: 0, requested_gross_cents: 0, open_payouts: 0 };

/**
 * Solo el resumen (creator_money_summary), sin descargar movimientos ni cobros: para Inicio. Si falla, lanza (la
 * página muestra su error.tsx) en lugar de enseñar 0 € como si fuera el saldo.
 */
// Memorizada por petición: el layout (pastilla de la cartera) y Mi cartera / Cuenta la piden en el mismo render.
export const getMoneySummary = cache(async (userId: string): Promise<MoneySummary> => {
  const supabase = await createClient();
  const { data: totals, error } = await supabase.rpc("creator_money_summary", { p_creator: userId });
  if (error) {
    reportError("creator_money_summary", error, { userId });
    throw new Error("No se ha podido leer tu saldo.");
  }
  const t = (totals as unknown as CreatorMoneySummary | null) ?? EMPTY;
  return {
    generated_cents: t.generated_cents,
    available_cents: t.available_cents,
    reserved_cents: t.reserved_cents,
    pending_cents: t.pending_cents,
    paid_cents: t.paid_net_cents,
    paid_gross_cents: t.paid_gross_cents,
    requested_cents: t.requested_net_cents,
    pending_bonus_cents: t.pending_bonus_cents ?? 0,
    bonus_possible_cents: t.bonus_possible_cents ?? 0,
    in_review_cents: t.in_review_cents ?? 0,
    awaiting_publication_cents: t.awaiting_publication_cents ?? 0,
  };
});

/** Comisión de gestión de un vídeo (auditoría de Joan, 05/12/2026, C2): el precio acordado, el % y lo que se descuenta. */
export type EarningFee = { pct: number; price_cents: number; fee_cents: number };

/**
 * Desglose de la comisión de cada pago de vídeo: la ganancia se guarda ya neta (90 € de un vídeo de 100 € con un 10 %)
 * y en Mi cartera no se veía de dónde salía. Precio del vídeo (sin el sobreprecio de campañas antiguas) − lo cobrado.
 * Solo filas del propio creador (service role filtrada por creator_id: las columnas de precio no las lee su sesión).
 */
async function earningFees(userId: string, earnings: Earning[]): Promise<Map<string, EarningFee>> {
  const out = new Map<string, EarningFee>();
  const videoIds = earnings.filter((e) => e.kind === "video" && e.video_id && e.amount_cents > 0).map((e) => e.video_id as string);
  if (!videoIds.length) return out;
  try {
    const admin = createAdminClient();
    // Vídeo y su solicitud en una sola consulta (antes dos seguidas; revisión de la app, 11/12/2026).
    const videos = await inChunks(videoIds, (ids) => admin.from("campaign_videos").select("id, price_cents, application_id, campaign_applications(markup_pct, creator_fee_pct, creator_id)").eq("creator_id", userId).in("id", ids));
    const videoById = new Map(videos.map((v) => [v.id, v]));
    for (const e of earnings) {
      const v = e.video_id ? videoById.get(e.video_id) : null;
      const a = v?.campaign_applications?.creator_id === userId ? v.campaign_applications : null;
      if (!v || v.price_cents == null || !a || !(Number(a.creator_fee_pct) > 0)) continue;
      const price = creatorShareCents(v.price_cents, a.markup_pct);
      const fee = price - e.amount_cents;
      if (fee > 0) out.set(e.id, { pct: Number(a.creator_fee_pct), price_cents: price, fee_cents: fee });
    }
  } catch (err) {
    // Es un detalle: sin él se ve lo cobrado, como antes.
    reportError("earningFees", err, { userId });
  }
  return out;
}

export async function getMyEarnings(userId: string): Promise<{ earnings: (Earning & { fee?: EarningFee })[]; payouts: Payout[]; summary: MoneySummary }> {
  const supabase = await createClient();
  const [{ data: earnings, error: e1 }, { data: payouts, error: e2 }, summary] = await Promise.all([
    supabase.from("earnings").select("*").eq("creator_id", userId).order("created_at", { ascending: false }).limit(500),
    supabase.from("payouts").select("*").eq("creator_id", userId).order("requested_at", { ascending: false }),
    getMoneySummary(userId),
  ]);
  // Si falla la lectura, lanza (error.tsx) en vez de enseñar «no hay movimientos» o permitir pedir un cobro repetido.
  if (e1 || e2) {
    reportError("getMyEarnings", e1 ?? e2, { userId });
    throw new Error("No se han podido leer tus movimientos.");
  }
  const fees = await earningFees(userId, earnings ?? []);
  return { earnings: (earnings ?? []).map((e) => (fees.has(e.id) ? { ...e, fee: fees.get(e.id) } : e)), payouts: payouts ?? [], summary };
}

/**
 * Vídeos aprobados y ganado con ellos: una sola fuente para Inicio, Mis vídeos y Estadísticas (#108). «videos» son
 * los vídeos aprobados (como el ranking); «paid» y «cents», los movimientos de vídeo no cancelados (los mismos que
 * suman al saldo), contados en SQL.
 */
export async function getVideoTotals(userId: string): Promise<CreatorVideoTotals> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("creator_video_totals", { p_creator: userId });
  if (error) {
    reportError("creator_video_totals", error, { userId });
    throw new Error("No se han podido leer tus vídeos.");
  }
  const t = (data as unknown as Partial<CreatorVideoTotals> | null) ?? {};
  return { videos: Number(t.videos ?? 0), paid: Number(t.paid ?? 0), cents: Number(t.cents ?? 0) };
}

/** Desglose de un cobro: bruto − gestión = neto (lo que se transfiere). Una sola definición para pantallas y correos (#53). */
export function payoutBreakdown(p: Pick<Payout, "amount_cents" | "fee_cents" | "fee_pct" | "net_cents"> & { bank_fee_cents?: number | null }) {
  const net = p.net_cents ?? p.amount_cents - (p.fee_cents ?? 0);
  const fee = p.fee_cents ?? 0;
  // fee_cents incluye la transferencia a un banco que no es Revolut (17/11/2026); si se conoce, se enseña aparte.
  const bank = Math.min(fee, Math.max(0, p.bank_fee_cents ?? 0));
  const parts = [fee - bank ? `${formatMoney(fee - bank)} de gestión` : "", bank ? `${formatMoney(bank)} de transferencia` : ""].filter(Boolean);
  return {
    gross_cents: p.amount_cents,
    fee_cents: fee,
    bank_fee_cents: bank,
    net_cents: net,
    fee_pct: Number(p.fee_pct ?? 0),
    // Sin el %: con el cobro anticipado solo se aplica a lo que aún no tenía los días de espera.
    text: fee ? `${formatMoney(p.amount_cents)} − ${parts.join(" − ")} = ${formatMoney(net)}` : formatMoney(net),
  };
}

export interface SoundRow {
  sound: string;
  campaign: string;
  videos: number;
  fixed_cents: number;
  bonus_cents: number;
}

/** Una fila de creator_earning_breakdown: movimientos no cancelados agrupados por tipo, referido, sound y campaña. */
export interface EarningGroup {
  kind: string;
  source_creator_id: string | null;
  sound: string | null;
  campaign_id: string | null;
  campaign_name: string | null;
  n: number;
  cents: number;
}

/**
 * Totales del creador sin tope de filas (#auditoría I10): «Ganado con referidos», «Ganado en bonus» y la tabla por
 * sound salían de los últimos 500 movimientos (getMyEarnings). Se agregan en SQL y se leen todas las filas.
 */
export async function getEarningBreakdown(userId: string): Promise<EarningGroup[]> {
  const admin = createAdminClient();
  try {
    const rows = await fetchAll((from, to) => admin.rpc("creator_earning_breakdown", { p_creator: userId }).range(from, to));
    return rows.map((r) => ({ ...r, n: Number(r.n ?? 0), cents: Number(r.cents ?? 0) }));
  } catch (error) {
    reportError("creator_earning_breakdown", error, { userId });
    throw new Error("No se han podido leer tus ganancias.");
  }
}

/** Suma por tipo de movimiento (video, bonus, referral, adjustment). */
export function totalByKind(groups: EarningGroup[], kind: string): number {
  return groups.reduce((a, g) => (g.kind === kind ? a + g.cents : a), 0);
}

/** Ganado con cada referido (source_creator_id → céntimos). */
export function referralBySource(groups: EarningGroup[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const g of groups) if (g.kind === "referral" && g.source_creator_id) out.set(g.source_creator_id, (out.get(g.source_creator_id) ?? 0) + g.cents);
  return out;
}

/**
 * Ganancias agrupadas por sound y campaña (#108): dos campañas con el mismo sound salen en filas distintas.
 * Mismos movimientos que getVideoTotals (vídeo y bonus no cancelados).
 */
export function bySound(groups: EarningGroup[]): SoundRow[] {
  const map = new Map<string, SoundRow>();
  for (const e of groups) {
    if (e.kind !== "video" && e.kind !== "bonus") continue;
    const key = `${e.sound || "—"}|${e.campaign_id ?? e.campaign_name ?? "—"}`;
    const row = map.get(key) ?? { sound: e.sound || "—", campaign: e.campaign_name || "—", videos: 0, fixed_cents: 0, bonus_cents: 0 };
    if (e.kind === "video") {
      row.videos += e.n;
      row.fixed_cents += e.cents;
    } else row.bonus_cents += e.cents;
    map.set(key, row);
  }
  return [...map.values()].sort((a, b) => b.fixed_cents + b.bonus_cents - (a.fixed_cents + a.bonus_cents));
}

export const earningKindLabel: Record<Earning["kind"], string> = { video: "Vídeo aprobado", bonus: "Premio o bonus", referral: "Referido", adjustment: "Ajuste" };
export const earningStatusLabel: Record<Earning["status"], string> = { pending: "Pendiente", available: "Disponible", paid: "Pagado", cancelled: "Cancelado" };
/** Estado visible de un movimiento: los disponibles que ya están en un cobro abierto se ven como "Reservado en cobro" (#105). */
export function earningStatusText(e: Pick<Earning, "status" | "payout_id">): string {
  if (e.status === "available" && e.payout_id) return "Reservado en cobro";
  return earningStatusLabel[e.status];
}
export const payoutStatusLabel: Record<Payout["status"], string> = { requested: "Esperando tu factura", invoice_received: "Factura recibida · en proceso", paid: "Pagado", rejected: "Rechazado" };

/** Estado del cobro para el creador: los de PayPal (particulares) no esperan factura. */
export function payoutStatusText(p: { status: Payout["status"]; method?: string | null }): string {
  return p.method === "paypal" && p.status === "requested" ? "Pedido · te lo enviamos por PayPal" : payoutStatusLabel[p.status];
}
