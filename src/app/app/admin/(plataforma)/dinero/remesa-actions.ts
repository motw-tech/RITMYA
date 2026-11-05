"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatMoney } from "@/lib/pricing";
import { dbErrorMessage, reportError } from "@/lib/db";
import { audit } from "@/lib/audit";
import { permissionError } from "@/lib/admin-permissions";
import { userContact } from "@/lib/notify";
import { execAdyenPayout, execCancelPayoutBatch, execConfirmPayoutBatch, maybeRequireApproval, pendingPayoutApproval } from "@/lib/money-ops";
import type { ActionState } from "@/lib/action-state";
import { buildPain001, isValidIban, normalizeIban, sepaDebtorFromEnv } from "@/lib/payments/sepa";
import { isSepaIban } from "@/lib/creator/fiscal";
import { inChunks } from "@/lib/paginate";

/**
 * Remesas SEPA de cobros a creadores (#56): se genera el XML pain.001 con los cobros con factura recibida, se sube
 * al banco y, cuando el banco lo ejecuta, se confirma la remesa (los cobros pasan a pagados con su referencia).
 * Todo exige el permiso «Pagar cobros»; confirmar una remesa y pagar con Adyen pasan por la doble aprobación por
 * encima del umbral, igual que marcar un cobro como pagado (#299).
 */

type Result = { ok: boolean; error?: string; info?: string; xml?: string; filename?: string };
type Fiscal = { fiscal_name?: string; tax_id?: string; iban?: string; bic?: string };

const fromState = (r: ActionState): Result => (r.error ? { ok: false, error: r.error } : { ok: true, info: r.info });

const madridDate = (d = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid" }).format(d);

export async function generatePayoutBatch(input: { payout_ids: string[]; execution_date: string }): Promise<Result> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "money.pay");
  if (denied) return { ok: false, error: denied };
  const p = z.object({ payout_ids: z.array(z.string().uuid()).min(1).max(500), execution_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).safeParse(input);
  if (!p.success) return { ok: false, error: "Elige los cobros y la fecha de ejecución." };
  if (p.data.execution_date < madridDate()) return { ok: false, error: "La fecha de ejecución no puede ser pasada." };
  const debtor = sepaDebtorFromEnv();
  if (!debtor) return { ok: false, error: "Falta la cuenta de Viralizamos para las remesas (SEPA_DEBTOR_NAME y SEPA_DEBTOR_IBAN)." };
  const admin = createAdminClient();
  const ids = [...new Set(p.data.payout_ids)];
  // Hasta 500 cobros: por lotes de 200 ids (un .in() con cientos de UUID no cabe en la URL). Una lectura que falla no
  // puede pasar por «algún cobro ya no existe» ni dejar a alguien sin datos fiscales.
  const read = await (async () => {
    try {
      const payouts = await inChunks(ids, (chunk) => admin.from("payouts").select("id, creator_id, status, amount_cents, net_cents, invoice_number, batch_id, transfer_provider_ref").in("id", chunk));
      const creators = await inChunks(payouts.map((x) => x.creator_id), (chunk) => admin.from("creators").select("user_id, display_name, fiscal").in("user_id", chunk));
      return { payouts, creators };
    } catch (e) {
      reportError("remesa: leer cobros", e, { n: ids.length });
      return null;
    }
  })();
  if (!read) return { ok: false, error: "No se han podido leer los cobros. Inténtalo de nuevo." };
  const { payouts, creators } = read;
  if (payouts.length !== ids.length) return { ok: false, error: "Algún cobro ya no existe. Recarga la página." };
  if (payouts.some((x) => x.status !== "invoice_received")) return { ok: false, error: "Solo se remesan cobros con la factura recibida." };
  if (payouts.some((x) => x.transfer_provider_ref)) return { ok: false, error: "Algún cobro ya tiene una transferencia de Adyen iniciada: no se puede remesar. Recarga la página." };
  if (payouts.some((x) => x.batch_id)) return { ok: false, error: "Algún cobro ya está en otra remesa. Recarga la página." };
  const fiscal = (id: string) => ((creators.find((c) => c.user_id === id)?.fiscal ?? {}) as Fiscal);
  const bad = payouts.filter((x) => !isValidIban(fiscal(x.creator_id).iban));
  if (bad.length) return { ok: false, error: `IBAN no válido en: ${bad.map((x) => creators.find((c) => c.user_id === x.creator_id)?.display_name ?? x.creator_id.slice(0, 8)).join(", ")}. Pídeles que lo corrijan en Mi dinero.` };
  // Una remesa SEPA solo admite IBAN de la zona SEPA: los demás se rechazarían en el banco.
  const outside = payouts.filter((x) => !isSepaIban(fiscal(x.creator_id).iban));
  if (outside.length) return { ok: false, error: `IBAN fuera de la zona SEPA en: ${outside.map((x) => creators.find((c) => c.user_id === x.creator_id)?.display_name ?? x.creator_id.slice(0, 8)).join(", ")}. Solo pagamos a cuentas SEPA: pídeles una cuenta de la zona SEPA en Mi dinero.` };

  const stamp = new Date().toISOString().replace(/[-:TZ.]/g, "").slice(0, 14);
  const reference = `VZ${stamp}`;
  let xml: string;
  try {
    xml = buildPain001({
      messageId: reference,
      createdAt: new Date(),
      executionDate: p.data.execution_date,
      debtor,
      transfers: payouts.map((x) => {
        const f = fiscal(x.creator_id);
        return {
          endToEndId: `VZ-${x.id.replace(/-/g, "").slice(0, 24)}`,
          amountCents: x.net_cents ?? x.amount_cents,
          creditorName: f.fiscal_name || creators.find((c) => c.user_id === x.creator_id)?.display_name || "Creador",
          creditorIban: normalizeIban(f.iban ?? ""),
          creditorBic: f.bic ?? null,
          remittance: `Viralizamos · cobro ${x.invoice_number ? `factura ${x.invoice_number}` : x.id.slice(0, 8)}`,
        };
      }),
    });
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "No se pudo generar la remesa." };
  }
  const total = payouts.reduce((a, x) => a + (x.net_cents ?? x.amount_cents), 0);
  const { error } = await admin.rpc("create_payout_batch", { p_payouts: ids, p_reference: reference, p_execution_date: p.data.execution_date, p_expected_total: total, p_xml: xml, p_debtor_iban: debtor.iban, p_actor: s.userId });
  if (error) return { ok: false, error: dbErrorMessage(error) };
  revalidatePath("/app/admin/dinero");
  return { ok: true, xml, filename: `${reference}.xml`, info: `Remesa ${reference}: ${ids.length} cobro(s), ${formatMoney(total)}. Súbela a tu banco y confírmala cuando se ejecute.` };
}

export async function downloadPayoutBatch(batchId: string): Promise<Result> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "money.pay");
  if (denied) return { ok: false, error: denied };
  if (!z.string().uuid().safeParse(batchId).success) return { ok: false, error: "Remesa no válida." };
  const { data } = await createAdminClient().from("payout_batches").select("reference, xml, payouts_count, total_cents").eq("id", batchId).maybeSingle();
  if (!data) return { ok: false, error: "Remesa no encontrada." };
  // El XML lleva titulares e IBAN de los creadores: cada descarga queda en Actividad.
  await audit(s.userId, "payout_batch.downloaded", "payout_batch", batchId, { reference: data.reference, payouts: data.payouts_count, total_cents: data.total_cents });
  return { ok: true, xml: data.xml, filename: `${data.reference}.xml` };
}

export async function confirmPayoutBatch(batchId: string): Promise<Result> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "money.pay");
  if (denied) return { ok: false, error: denied };
  if (!z.string().uuid().safeParse(batchId).success) return { ok: false, error: "Remesa no válida." };
  const { data: b, error } = await createAdminClient().from("payout_batches").select("reference, status, total_cents, payouts_count").eq("id", batchId).maybeSingle();
  if (error) return { ok: false, error: dbErrorMessage(error) };
  if (!b) return { ok: false, error: "Remesa no encontrada." };
  if (b.status !== "generated") return { ok: false, error: "Esta remesa ya no está pendiente de confirmar." };
  const pending = await maybeRequireApproval(s.userId, "payout_batch_confirm", Number(b.total_cents), { batch_id: batchId }, `Confirmar la remesa ${b.reference} (${b.payouts_count} cobro(s), ${formatMoney(Number(b.total_cents))})`);
  if (pending) return fromState(pending);
  return fromState(await execConfirmPayoutBatch(s.userId, batchId));
}

/**
 * Marca la remesa como enviada al banco (E2): desde ese momento anularla pasa por la doble aprobación, porque el
 * banco puede ejecutarla igualmente.
 */
export async function markPayoutBatchSent(batchId: string): Promise<Result> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "money.pay");
  if (denied) return { ok: false, error: denied };
  if (!z.string().uuid().safeParse(batchId).success) return { ok: false, error: "Remesa no válida." };
  const { data, error } = await createAdminClient().from("payout_batches").update({ sent_at: new Date().toISOString() }).eq("id", batchId).eq("status", "generated").is("sent_at", null).select("reference, payouts_count, total_cents");
  if (error) return { ok: false, error: dbErrorMessage(error) };
  if (!data?.length) return { ok: false, error: "Esta remesa ya estaba enviada o ya no está abierta. Recarga la página." };
  await audit(s.userId, "payout_batch.sent", "payout_batch", batchId, { reference: data[0].reference, payouts: data[0].payouts_count, total_cents: data[0].total_cents });
  revalidatePath("/app/admin/dinero");
  return { ok: true, info: `Remesa ${data[0].reference} marcada como enviada al banco. Confírmala cuando el banco la ejecute.` };
}

/**
 * Anula una remesa abierta. Si aún no se ha enviado al banco, al momento; si ya se envió (el banco puede
 * ejecutarla igualmente), pasa por la doble aprobación por encima del umbral (E2).
 */
export async function cancelPayoutBatch(batchId: string): Promise<Result> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "money.pay");
  if (denied) return { ok: false, error: denied };
  if (!z.string().uuid().safeParse(batchId).success) return { ok: false, error: "Remesa no válida." };
  const { data: b, error } = await createAdminClient().from("payout_batches").select("reference, status, sent_at, total_cents, payouts_count").eq("id", batchId).maybeSingle();
  if (error) return { ok: false, error: dbErrorMessage(error) };
  if (!b) return { ok: false, error: "Remesa no encontrada." };
  if (b.status !== "generated") return { ok: false, error: "Esta remesa ya no está abierta." };
  if (b.sent_at) {
    const pending = await maybeRequireApproval(s.userId, "payout_batch_cancel", Number(b.total_cents), { batch_id: batchId }, `Anular la remesa ${b.reference} ya enviada al banco (${b.payouts_count} cobro(s), ${formatMoney(Number(b.total_cents))})`);
    if (pending) return fromState(pending);
  }
  return fromState(await execCancelPayoutBatch(s.userId, batchId));
}

/** Inicia la transferencia de un cobro con Adyen (solo si está configurado). El cobro se marca pagado al confirmarse. */
export async function payoutWithAdyen(payoutId: string): Promise<Result> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "money.pay");
  if (denied) return { ok: false, error: denied };
  if (!z.string().uuid().safeParse(payoutId).success) return { ok: false, error: "Cobro no válido." };
  const { data: p, error } = await createAdminClient().from("payouts").select("id, creator_id, status, amount_cents, net_cents, transfer_provider_ref, batch_id").eq("id", payoutId).maybeSingle();
  if (error) return { ok: false, error: dbErrorMessage(error) };
  if (!p || p.status !== "invoice_received") return { ok: false, error: "Solo se pagan cobros con la factura recibida." };
  if (p.batch_id) return { ok: false, error: "Este cobro está en una remesa SEPA: no se puede pagar también con Adyen." };
  if (p.transfer_provider_ref && !p.transfer_provider_ref.startsWith("pending:")) return { ok: false, error: "Este cobro ya tiene una transferencia iniciada." };
  // Con un pago pendiente de aprobación no se pide otro (E1).
  const waiting = await pendingPayoutApproval(p.id);
  if (waiting && "error" in waiting) return { ok: false, error: waiting.error };
  if (waiting) return { ok: false, error: `Este cobro ya tiene una petición pendiente de aprobación: «${waiting.summary}». Espera a que se decida.` };
  const net = p.net_cents ?? p.amount_cents;
  const { name } = await userContact(p.creator_id);
  const pending = await maybeRequireApproval(s.userId, "payout_adyen", net, { id: p.id }, `Pagar con Adyen ${formatMoney(net)} a ${name}`);
  if (pending) return fromState(pending);
  return fromState(await execAdyenPayout(s.userId, p.id));
}

/** Adyen confirma que la transferencia no se hizo o se devolvió: el cobro vuelve a estar libre (#295). */
export async function releaseAdyenTransfer(payoutId: string, note: string): Promise<Result> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "money.pay");
  if (denied) return { ok: false, error: denied };
  const p = z.object({ id: z.string().uuid(), note: z.string().trim().min(3).max(300) }).safeParse({ id: payoutId, note });
  if (!p.success) return { ok: false, error: "Escribe qué ha pasado con la transferencia." };
  const { error } = await createAdminClient().rpc("release_payout_transfer", { p_payout: p.data.id, p_actor: s.userId, p_note: p.data.note });
  if (error) return { ok: false, error: dbErrorMessage(error) };
  revalidatePath("/app/admin/dinero");
  return { ok: true, info: "Transferencia marcada como fallida: el cobro vuelve a estar pendiente de pago." };
}
