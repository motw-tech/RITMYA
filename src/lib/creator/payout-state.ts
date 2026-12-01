import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCommissions, getPanelContent } from "@/lib/config";
import { isRevolutIban } from "@/lib/creator/fiscal";
import { invoiceFree, type FiscalInput } from "@/lib/creator/validation";
import { formatMoney } from "@/lib/pricing";
import { reportError } from "@/lib/db";
import type { Payout } from "@/lib/database.types";

/**
 * Estado del cobro del creador: cuánto puede cobrar ya sin comisión, el anticipado, la comisión de transferencia y si
 * puede pedirlo. Lo usan Mi cartera y la hoja de saldo de la app (19/11/2026), con las mismas reglas:
 * - Cobro a {payout_wait_days} días sin comisión o anticipado con comisión (reunión del 06/11/2026), anticipado solo
 *   desde early_payout_min_eur (17/11/2026).
 * - Todos cobran a su IBAN (17/11/2026; PayPal, próximamente): sin IBAN no se puede pedir. A Revolut gratis; a otro
 *   banco, la comisión de transferencia en cada cobro.
 */
export async function getPayoutState<P extends Pick<Payout, "status">>(userId: string, fiscalRaw: unknown, payouts: P[]) {
  const [panel, com] = await Promise.all([getPanelContent(), getCommissions()]);
  const { data: q, error: qErr } = await createAdminClient().rpc("creator_payout_quote", { p_creator: userId, p_wait_days: com.payout_wait_days });
  // Sin el desglose no se enseña «0 €» con los botones desactivados: falla la página, como getMyEarnings.
  if (qErr) {
    reportError("creator_payout_quote", qErr, { userId });
    throw new Error("No se ha podido calcular lo que puedes cobrar.");
  }
  const waitDays = com.payout_wait_days;
  const feePct = com.early_payout_pct;
  const quoteRaw = (q ?? {}) as { matured_cents?: number; young_cents?: number; next_matures_at?: string | null };
  const matured = Number(quoteRaw.matured_cents ?? 0);
  const young = Number(quoteRaw.young_cents ?? 0);
  const earlyFee = Math.round((young * feePct) / 100);
  const fiscal = (fiscalRaw ?? null) as Partial<FiscalInput> | null;
  const hasFiscal = !!fiscal?.tax_id && !!fiscal?.iban;
  const revolut = isRevolutIban(fiscal?.iban);
  const bankFeeCents = Math.round(com.bank_transfer_fee_eur * 100);
  const bankFee = fiscal?.iban && !revolut ? bankFeeCents : 0;
  const maturedNet = Math.max(0, matured - bankFee);
  const earlyNet = Math.max(0, matured + young - earlyFee - bankFee);
  const noInvoice = invoiceFree(fiscal);
  const openPayout = payouts.find((p) => p.status === "requested" || p.status === "invoice_received");
  const minCents = Math.round(panel.payout_min_eur * 100);
  const minText = formatMoney(minCents);
  const earlyMinCents = Math.max(minCents, Math.round(com.early_payout_min_eur * 100));
  const earlyMinText = formatMoney(earlyMinCents);
  const canRequest = hasFiscal && !openPayout && matured >= minCents && matured > bankFee;
  const canEarly = hasFiscal && !openPayout && young > 0 && matured + young >= earlyMinCents;
  const earlyReason = !canEarly && !openPayout && hasFiscal ? (young === 0 ? "No tienes nada pendiente de cumplir los días." : `El cobro anticipado es a partir de ${earlyMinText}.`) : undefined;
  const reason = !hasFiscal ? (fiscal?.tax_id ? "Añade tu IBAN en tus datos de cobro (PayPal estará disponible muy pronto)." : "Rellena tus datos de cobro primero.") : openPayout ? "Ya tienes un cobro en curso." : matured < minCents ? (young ? `Aún no tienes ${minText} con ${waitDays} días.` : `Mínimo ${minText} disponibles.`) : undefined;
  return {
    panel, com, waitDays, feePct, matured, young, earlyFee, fiscal, hasFiscal, revolut, bankFee, bankFeeCents, maturedNet, earlyNet, noInvoice, openPayout,
    minCents, minText, earlyMinCents, earlyMinText, canRequest, canEarly, earlyReason, reason, nextMaturesAt: quoteRaw.next_matures_at ?? null,
  };
}
