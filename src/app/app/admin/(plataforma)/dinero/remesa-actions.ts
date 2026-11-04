"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendEmail, simpleMail } from "@/lib/email";
import { formatMoney } from "@/lib/pricing";
import { dbErrorMessage, logActivity, reportError } from "@/lib/db";
import { buildPain001, isValidIban, normalizeIban, sepaDebtorFromEnv } from "@/lib/payments/sepa";
import { adyenPayoutsConfig, startAdyenPayout } from "@/lib/payments/adyen-payouts";

/**
 * Remesas SEPA de cobros a creadores (#56): se genera el XML pain.001 con los cobros con factura recibida, se sube
 * al banco y, cuando el banco lo ejecuta, se confirma la remesa (los cobros pasan a pagados con su referencia).
 */

type Result = { ok: boolean; error?: string; info?: string; xml?: string; filename?: string };
type Fiscal = { fiscal_name?: string; tax_id?: string; iban?: string; bic?: string };

const madridDate = (d = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid" }).format(d);

export async function generatePayoutBatch(input: { payout_ids: string[]; execution_date: string }): Promise<Result> {
  const s = await requireRole("admin");
  const p = z.object({ payout_ids: z.array(z.string().uuid()).min(1).max(500), execution_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).safeParse(input);
  if (!p.success) return { ok: false, error: "Elige los cobros y la fecha de ejecución." };
  if (p.data.execution_date < madridDate()) return { ok: false, error: "La fecha de ejecución no puede ser pasada." };
  const debtor = sepaDebtorFromEnv();
  if (!debtor) return { ok: false, error: "Falta la cuenta de Viralizamos para las remesas (SEPA_DEBTOR_NAME y SEPA_DEBTOR_IBAN)." };
  const admin = createAdminClient();
  const ids = [...new Set(p.data.payout_ids)];
  const { data: payouts } = await admin.from("payouts").select("id, creator_id, status, amount_cents, net_cents, invoice_number, batch_id").in("id", ids);
  if ((payouts ?? []).length !== ids.length) return { ok: false, error: "Algún cobro ya no existe. Recarga la página." };
  if ((payouts ?? []).some((x) => x.status !== "invoice_received")) return { ok: false, error: "Solo se remesan cobros con la factura recibida." };
  const { data: creators } = await admin.from("creators").select("user_id, display_name, fiscal").in("user_id", [...new Set(payouts!.map((x) => x.creator_id))]);
  const fiscal = (id: string) => ((creators?.find((c) => c.user_id === id)?.fiscal ?? {}) as Fiscal);
  const bad = payouts!.filter((x) => !isValidIban(fiscal(x.creator_id).iban));
  if (bad.length) return { ok: false, error: `IBAN no válido en: ${bad.map((x) => creators?.find((c) => c.user_id === x.creator_id)?.display_name ?? x.creator_id.slice(0, 8)).join(", ")}. Pídeles que lo corrijan en Mi dinero.` };

  const stamp = new Date().toISOString().replace(/[-:TZ.]/g, "").slice(0, 14);
  const reference = `VZ${stamp}`;
  let xml: string;
  try {
    xml = buildPain001({
      messageId: reference,
      createdAt: new Date(),
      executionDate: p.data.execution_date,
      debtor,
      transfers: payouts!.map((x) => {
        const f = fiscal(x.creator_id);
        return {
          endToEndId: `VZ-${x.id.replace(/-/g, "").slice(0, 24)}`,
          amountCents: x.net_cents ?? x.amount_cents,
          creditorName: f.fiscal_name || creators?.find((c) => c.user_id === x.creator_id)?.display_name || "Creador",
          creditorIban: normalizeIban(f.iban ?? ""),
          creditorBic: f.bic ?? null,
          remittance: `Viralizamos · cobro ${x.invoice_number ? `factura ${x.invoice_number}` : x.id.slice(0, 8)}`,
        };
      }),
    });
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "No se pudo generar la remesa." };
  }
  const total = payouts!.reduce((a, x) => a + (x.net_cents ?? x.amount_cents), 0);
  const { error } = await admin.rpc("create_payout_batch", { p_payouts: ids, p_reference: reference, p_execution_date: p.data.execution_date, p_expected_total: total, p_xml: xml, p_debtor_iban: debtor.iban, p_actor: s.userId });
  if (error) return { ok: false, error: dbErrorMessage(error) };
  revalidatePath("/app/admin/dinero");
  return { ok: true, xml, filename: `${reference}.xml`, info: `Remesa ${reference}: ${ids.length} cobro(s), ${formatMoney(total)}. Súbela a tu banco y confírmala cuando se ejecute.` };
}

export async function downloadPayoutBatch(batchId: string): Promise<Result> {
  await requireRole("admin");
  if (!z.string().uuid().safeParse(batchId).success) return { ok: false, error: "Remesa no válida." };
  const { data } = await createAdminClient().from("payout_batches").select("reference, xml").eq("id", batchId).maybeSingle();
  if (!data) return { ok: false, error: "Remesa no encontrada." };
  return { ok: true, xml: data.xml, filename: `${data.reference}.xml` };
}

export async function confirmPayoutBatch(batchId: string): Promise<Result> {
  const s = await requireRole("admin");
  if (!z.string().uuid().safeParse(batchId).success) return { ok: false, error: "Remesa no válida." };
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("confirm_payout_batch", { p_batch: batchId, p_actor: s.userId });
  if (error) return { ok: false, error: dbErrorMessage(error) };
  const r = data as { paid: number; skipped: number; reference: string; creators: { creator_id: string; net_cents: number }[] };
  for (const c of r.creators) {
    const { data: u } = await admin.auth.admin.getUserById(c.creator_id);
    const email = u?.user?.email;
    if (!email) continue;
    const sent = await sendEmail(simpleMail(email, `Pago enviado: ${formatMoney(c.net_cents)}`, `Hemos hecho la transferencia de ${formatMoney(c.net_cents)} a tu cuenta (remesa ${r.reference}). Suele llegar en 1–2 días laborables.`));
    if (!sent.ok && !sent.skipped) reportError("confirmPayoutBatch: correo", sent.error, { creator: c.creator_id });
  }
  revalidatePath("/app/admin/dinero");
  revalidatePath("/app/creador", "layout");
  return { ok: true, info: `${r.paid} cobro(s) marcados como pagados${r.skipped ? ` · ${r.skipped} ya no estaban pendientes y se han dejado como estaban` : ""}.` };
}

export async function cancelPayoutBatch(batchId: string): Promise<Result> {
  const s = await requireRole("admin");
  if (!z.string().uuid().safeParse(batchId).success) return { ok: false, error: "Remesa no válida." };
  const { data, error } = await createAdminClient().rpc("cancel_payout_batch", { p_batch: batchId, p_actor: s.userId });
  if (error) return { ok: false, error: dbErrorMessage(error) };
  revalidatePath("/app/admin/dinero");
  return { ok: true, info: `Remesa anulada: ${(data as { released: number }).released} cobro(s) vuelven a estar disponibles.` };
}

/** Inicia la transferencia de un cobro con Adyen (solo si está configurado). El cobro se marca pagado al confirmarse. */
export async function payoutWithAdyen(payoutId: string): Promise<Result> {
  const s = await requireRole("admin");
  const cfg = adyenPayoutsConfig();
  if (!cfg) return { ok: false, error: "Los pagos con Adyen no están configurados." };
  if (!z.string().uuid().safeParse(payoutId).success) return { ok: false, error: "Cobro no válido." };
  const admin = createAdminClient();
  const { data: p } = await admin.from("payouts").select("id, creator_id, status, amount_cents, net_cents, transfer_provider_ref, batch_id").eq("id", payoutId).maybeSingle();
  if (!p || p.status !== "invoice_received") return { ok: false, error: "Solo se pagan cobros con la factura recibida." };
  if (p.transfer_provider_ref) return { ok: false, error: "Este cobro ya tiene una transferencia iniciada." };
  if (p.batch_id) {
    const { data: b } = await admin.from("payout_batches").select("status").eq("id", p.batch_id).maybeSingle();
    if (b?.status === "generated") return { ok: false, error: "Este cobro está en una remesa SEPA abierta." };
  }
  const { data: c } = await admin.from("creators").select("display_name, fiscal").eq("user_id", p.creator_id).maybeSingle();
  const f = (c?.fiscal ?? {}) as Fiscal;
  if (!isValidIban(f.iban)) return { ok: false, error: "El IBAN del creador no es válido." };
  try {
    const t = await startAdyenPayout(cfg, { amountCents: p.net_cents ?? p.amount_cents, iban: f.iban!, holderName: f.fiscal_name || c?.display_name || "Creador", reference: p.id, description: "Viralizamos · cobro" });
    await admin.from("payouts").update({ transfer_provider_ref: t.id }).eq("id", p.id);
    await logActivity(s.userId, "payout.adyen_transfer", "payout", p.id, { transfer: t.id, status: t.status });
    revalidatePath("/app/admin/dinero");
    return { ok: true, info: `Transferencia iniciada en Adyen (${t.id}, ${t.status}). Márcalo como pagado cuando Adyen la confirme.` };
  } catch (e) {
    reportError("payoutWithAdyen", e, { payout: payoutId });
    return { ok: false, error: e instanceof Error ? e.message : "No se pudo iniciar la transferencia." };
  }
}
