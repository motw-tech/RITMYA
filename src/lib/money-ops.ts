import "server-only";
import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { dbErrorMessage, reportError } from "@/lib/db";
import { mailInfo, sendEmail, simpleMail } from "@/lib/email";
import { userContact } from "@/lib/notify";
import { formatMoney } from "@/lib/pricing";
import { payoutBreakdown } from "@/lib/money";
import { audit } from "@/lib/audit";
import { hasPermission, type AdminPermission } from "@/lib/admin-permissions";
import type { ActionState } from "@/lib/action-state";
import type { MoneyApprovalKind, Profile } from "@/lib/database.types";
import { isValidIban } from "@/lib/payments/sepa";
import { AdyenRejectedError, adyenPayoutsConfig, startAdyenPayout } from "@/lib/payments/adyen-payouts";

/**
 * Operaciones de dinero del admin, separadas de las acciones para poder ejecutarlas también al aprobar una
 * petición de doble validación (#264). Cada una llama a su función transaccional de la base de datos.
 */

/* ---------- Doble aprobación (#264) ---------- */

/** Importe (céntimos) por encima del cual un pago o ajuste necesita la aprobación de otra persona. null = desactivado. */
export async function dualApprovalThresholdCents(): Promise<number | null> {
  const { data, error } = await createAdminClient().from("config").select("value").eq("key", "admin.security").maybeSingle();
  // Si no se puede leer, se exige la doble aprobación por prudencia… salvo que no exista la clave (desactivada).
  if (error) throw new Error(`No se pudo leer el umbral de doble aprobación: ${error.message}`);
  const v = (data?.value ?? null) as { dual_approval_above_eur?: number | null } | null;
  const eur = v?.dual_approval_above_eur;
  return typeof eur === "number" && Number.isFinite(eur) && eur > 0 ? Math.round(eur * 100) : null;
}

export const APPROVAL_PERMISSION: Record<MoneyApprovalKind, AdminPermission> = {
  payout_paid: "money.pay",
  payout_batch_confirm: "money.pay",
  payout_adyen: "money.pay",
  earning: "money.adjust",
  org_transaction: "money.adjust",
};

/** Si el importe supera el umbral, deja la operación pendiente de otra persona y devuelve el estado para el admin. */
export async function maybeRequireApproval(actorId: string, kind: MoneyApprovalKind, amountCents: number, payload: Record<string, unknown>, summary: string): Promise<ActionState | null> {
  const threshold = await dualApprovalThresholdCents();
  if (threshold == null || Math.abs(amountCents) <= threshold) return null;
  const admin = createAdminClient();
  const { data, error } = await admin.from("money_approvals").insert({ kind, payload: JSON.parse(JSON.stringify(payload)), amount_cents: Math.abs(amountCents), summary, requested_by: actorId }).select("id").single();
  if (error) return { error: dbErrorMessage(error) };
  await audit(actorId, "money.approval_requested", "money_approval", data.id, { kind, amount_cents: Math.abs(amountCents), summary });
  revalidatePath("/app/admin");
  revalidatePath("/app/admin/dinero");
  return { ok: true, info: `Supera ${formatMoney(threshold)}: queda pendiente de que otra persona del equipo lo apruebe (Bandeja → Aprobaciones de dinero).` };
}

/** Aprueba (y ejecuta) o rechaza una petición. Nunca la misma persona que la pidió. */
export async function decideApproval(approver: { userId: string; profile: Profile }, id: string, decision: "approve" | "reject", note?: string): Promise<ActionState> {
  const admin = createAdminClient();
  const { data: row, error } = await admin.from("money_approvals").select("*").eq("id", id).maybeSingle();
  if (error) return { error: dbErrorMessage(error) };
  if (!row || row.status !== "pending") return { error: "Esa petición ya no está pendiente." };
  if (row.requested_by === approver.userId) return { error: "No puedes aprobar tu propia petición: tiene que hacerlo otra persona del equipo." };
  if (!hasPermission(approver.profile, APPROVAL_PERMISSION[row.kind])) return { error: "No tienes permiso para aprobar este tipo de operación." };
  // Se reclama la petición antes de ejecutarla: dos personas a la vez no la ejecutan dos veces.
  const { data: claimed, error: claimError } = await admin
    .from("money_approvals")
    .update({ status: decision === "approve" ? "approved" : "rejected", decided_by: approver.userId, decided_at: new Date().toISOString(), decision_note: note || null })
    .eq("id", id)
    .eq("status", "pending")
    .select("id");
  if (claimError) return { error: dbErrorMessage(claimError) };
  if (!claimed?.length) return { error: "Otra persona acaba de decidir esta petición." };
  if (decision === "reject") {
    await audit(approver.userId, "money.approval_rejected", "money_approval", id, { kind: row.kind, requested_by: row.requested_by, note: note || null });
    return { ok: true, info: "Petición rechazada: no se ha movido dinero." };
  }
  const p = row.payload as Record<string, unknown>;
  const r =
    row.kind === "payout_paid"
      ? await execPayoutStatus(approver.userId, { id: String(p.id), status: "paid", note: (p.note as string) || undefined, without_invoice: !!p.without_invoice })
      : row.kind === "payout_batch_confirm"
        ? await execConfirmPayoutBatch(approver.userId, String(p.batch_id))
        : row.kind === "payout_adyen"
          ? await execAdyenPayout(approver.userId, String(p.id))
          : row.kind === "earning"
            ? await execAddEarning(approver.userId, p as unknown as EarningInput)
            : await execOrgTransaction(approver.userId, p as unknown as OrgTxInput);
  await admin.from("money_approvals").update({ status: r.error ? "failed" : "approved", result: JSON.parse(JSON.stringify(r)) }).eq("id", id);
  await audit(approver.userId, r.error ? "money.approval_failed" : "money.approval_approved", "money_approval", id, { kind: row.kind, requested_by: row.requested_by, amount_cents: row.amount_cents, error: r.error ?? null });
  return r.error ? { error: `Aprobada, pero la operación ha fallado: ${r.error}` } : { ok: true, info: `Aprobada y ejecutada. ${r.info ?? ""}`.trim() };
}

/* ---------- Cobros ---------- */

export interface PayoutInput {
  id: string;
  status: "requested" | "invoice_received" | "paid" | "rejected";
  note?: string;
  without_invoice?: boolean;
}

/**
 * Cambia el estado de un cobro con la máquina de estados de la función set_payout_status (#11). El correo indica el
 * NETO transferido (#53) y el admin ve si salió.
 */
export async function execPayoutStatus(actorId: string, d: PayoutInput): Promise<ActionState> {
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("set_payout_status", { p_payout: d.id, p_status: d.status, p_actor: actorId, p_note: d.note || null, p_without_invoice: !!d.without_invoice });
  if (error) {
    if (error.hint === "no_invoice") return { error: error.message, confirm: "Este cobro no tiene factura. ¿Pagarlo igualmente? Quedará registrado." };
    return { error: dbErrorMessage(error) };
  }
  const r = data as { creator_id: string; amount_cents: number; fee_cents: number; net_cents: number };
  let info: string | undefined;
  if (d.status === "paid" || d.status === "rejected") {
    const { email, name } = await userContact(r.creator_id);
    if (email) {
      const b = payoutBreakdown({ amount_cents: r.amount_cents, fee_cents: r.fee_cents, fee_pct: r.amount_cents ? Math.round((r.fee_cents / r.amount_cents) * 1000) / 10 : 0, net_cents: r.net_cents });
      const net = formatMoney(b.net_cents);
      const mail =
        d.status === "paid"
          ? simpleMail(email, `Pago enviado: ${net}`, `Hola ${name}, hemos hecho la transferencia de ${net} a tu cuenta (${b.text}). Suele llegar en 1–2 días laborables.`, undefined, "payout.paid")
          : simpleMail(email, `Tu cobro de ${net} necesita cambios`, `Hola ${name}, no hemos podido procesar tu cobro de ${net}.${d.note ? ` Motivo: ${d.note}` : ""} Tu saldo vuelve a estar disponible: revisa tus datos o tu factura en Mi dinero y vuelve a pedirlo.`, undefined, "payout.rejected");
      info = mailInfo(await sendEmail(mail, { creator_id: r.creator_id, payout_id: d.id }), email);
    }
  }
  revalidatePath("/app/admin/dinero");
  revalidatePath(`/app/admin/creadores/${r.creator_id}`);
  revalidatePath("/app/creador", "layout");
  return { ok: true, info };
}

/* ---------- Remesas SEPA y pagos con Adyen (#56, #294, #299, #300) ---------- */

/** Confirma que el banco ha ejecutado la remesa: los cobros pasan a pagados (función confirm_payout_batch) y se avisa a cada creador. */
export async function execConfirmPayoutBatch(actorId: string, batchId: string): Promise<ActionState> {
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("confirm_payout_batch", { p_batch: batchId, p_actor: actorId });
  if (error) return { error: dbErrorMessage(error) };
  const r = data as { paid: number; reference: string; creators: { creator_id: string; net_cents: number }[] };
  let failed = 0;
  for (const c of r.creators) {
    const { email, name } = await userContact(c.creator_id);
    if (!email) continue;
    const sent = await sendEmail(simpleMail(email, `Pago enviado: ${formatMoney(c.net_cents)}`, `Hola ${name}, hemos hecho la transferencia de ${formatMoney(c.net_cents)} a tu cuenta (remesa ${r.reference}). Suele llegar en 1–2 días laborables.`, undefined, "payout.paid"), { creator_id: c.creator_id });
    if (!sent.ok && !sent.skipped) failed++;
  }
  revalidatePath("/app/admin/dinero");
  revalidatePath("/app/creador", "layout");
  return { ok: true, info: `Remesa ${r.reference}: ${r.paid} cobro(s) marcados como pagados.${failed ? ` No se ha podido avisar por correo a ${failed} creador(es).` : ""}` };
}

/**
 * Inicia la transferencia de un cobro con Adyen. El cobro se reclama antes en la base de datos
 * (claim_payout_transfer, con bloqueo): dos clics o dos admins a la vez no lanzan dos transferencias, y la petición
 * a Adyen usa el id del cobro como clave de idempotencia. Si Adyen rechaza la petición se libera el cobro; si no hay
 * respuesta (tiempo agotado) queda reclamado y se puede repetir pasados 10 minutos sin riesgo de duplicar.
 */
export async function execAdyenPayout(actorId: string, payoutId: string): Promise<ActionState> {
  const cfg = adyenPayoutsConfig();
  if (!cfg) return { error: "Los pagos con Adyen no están configurados." };
  const admin = createAdminClient();
  const { data: p, error: readError } = await admin.from("payouts").select("id, creator_id, status, amount_cents, net_cents").eq("id", payoutId).maybeSingle();
  if (readError) return { error: dbErrorMessage(readError) };
  if (!p) return { error: "Cobro no encontrado." };
  const { data: c } = await admin.from("creators").select("display_name, fiscal").eq("user_id", p.creator_id).maybeSingle();
  const f = (c?.fiscal ?? {}) as { fiscal_name?: string; iban?: string };
  if (!isValidIban(f.iban)) return { error: "El IBAN del creador no es válido." };
  const { data: claimed, error: claimError } = await admin.rpc("claim_payout_transfer", { p_payout: p.id, p_actor: actorId });
  if (claimError) return { error: dbErrorMessage(claimError) };
  const claim = (claimed as { claim: string }).claim;
  let transfer: { id: string; status: string };
  try {
    transfer = await startAdyenPayout(cfg, { amountCents: p.net_cents ?? p.amount_cents, iban: f.iban!, holderName: f.fiscal_name || c?.display_name || "Creador", reference: p.id, description: "Viralizamos · cobro" });
  } catch (e) {
    reportError("execAdyenPayout", e, { payout: p.id });
    if (e instanceof AdyenRejectedError) {
      // Adyen ha respondido que no: no hay transferencia, el cobro queda libre.
      const { error } = await admin.rpc("finish_payout_transfer", { p_payout: p.id, p_claim: claim, p_ref: null, p_actor: actorId });
      if (error) reportError("execAdyenPayout: liberar", error, { payout: p.id });
      return { error: e.message };
    }
    return { error: "No hemos recibido respuesta de Adyen. El cobro queda bloqueado: comprueba en Adyen si la transferencia existe y vuelve a pulsar «Pagar con Adyen» dentro de 10 minutos (no se duplicará)." };
  }
  const { error: saveError } = await admin.rpc("finish_payout_transfer", { p_payout: p.id, p_claim: claim, p_ref: transfer.id, p_actor: actorId });
  if (saveError) {
    // La transferencia existe: el cobro sigue reclamado (no se puede volver a pagar) y queda el rastro para revisarlo.
    reportError("execAdyenPayout: guardar referencia", saveError, { payout: p.id, transfer: transfer.id });
    await audit(actorId, "payout.adyen_unsaved", "payout", p.id, { transfer: transfer.id, status: transfer.status, error: saveError.message });
    return { error: `Transferencia ${transfer.id} creada en Adyen, pero no se ha podido guardar en el cobro (${dbErrorMessage(saveError)}). No lo pagues por otra vía: revísalo antes.` };
  }
  revalidatePath("/app/admin/dinero");
  return { ok: true, info: `Transferencia iniciada en Adyen (${transfer.id}, ${transfer.status}). Márcalo como pagado cuando Adyen la confirme.` };
}

/* ---------- Movimientos de creadores ---------- */

export interface EarningInput {
  creator_id: string;
  kind: "bonus" | "adjustment";
  cents: number;
  campaign_id?: string | null;
  cost_bearer?: "org" | "viralizamos" | null;
  sound?: string | null;
  description?: string | null;
  status: "pending" | "available";
}

/** Bonus o ajuste (función add_earning, en una transacción). Genera la comisión de referido si procede (#159). */
export async function execAddEarning(actorId: string, d: EarningInput): Promise<ActionState> {
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("add_earning", {
    p_creator: d.creator_id,
    p_kind: d.kind,
    p_cents: d.cents,
    p_status: d.status,
    p_campaign: d.campaign_id || null,
    p_sound: d.sound || null,
    p_description: d.description || null,
    p_cost_bearer: d.kind === "bonus" ? d.cost_bearer ?? "viralizamos" : null,
    p_actor: actorId,
  });
  if (error) return { error: dbErrorMessage(error) };
  const r = data as { referral: { cents: number; pct: number } | null; charged_org: boolean };
  revalidatePath(`/app/admin/creadores/${d.creator_id}`);
  revalidatePath("/app/admin/dinero");
  revalidatePath("/app/creador", "layout");
  if (r.charged_org) revalidatePath("/app/artista", "layout");
  return { ok: true, info: ["Movimiento guardado.", r.charged_org ? "Cargado a la organización." : "", r.referral ? `Comisión de referido generada: ${formatMoney(r.referral.cents)} (${r.referral.pct} %).` : ""].filter(Boolean).join(" ") };
}

/* ---------- Saldo de organizaciones ---------- */

export interface OrgTxInput {
  org_id: string;
  kind: "deposit" | "adjustment" | "refund";
  cents: number;
  reason: string;
  service_pct?: number | null;
  request_id?: string | null;
}

/** Ingreso (con su % de servicio), devolución o ajuste: función transaccional org_transaction. */
export async function execOrgTransaction(actorId: string, d: OrgTxInput): Promise<ActionState> {
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("org_transaction", { p_org: d.org_id, p_kind: d.kind, p_cents: d.cents, p_reason: d.reason, p_service_pct: d.kind === "deposit" ? d.service_pct ?? null : null, p_actor: actorId, p_request_id: d.request_id ?? null });
  if (error) return { error: dbErrorMessage(error) };
  const r = data as { duplicate: boolean; fee_cents: number; service_pct: number | null; balance_cents: number };
  revalidatePath(`/app/admin/artistas/${d.org_id}`);
  revalidatePath("/app/artista", "layout");
  if (r.duplicate) return { ok: true, info: "Ese movimiento ya estaba registrado (doble envío): no se ha duplicado." };
  return { ok: true, info: `Guardado.${r.fee_cents ? ` Servicio ${r.service_pct} %: ${formatMoney(r.fee_cents)}.` : ""} Saldo: ${formatMoney(r.balance_cents)}.` };
}
