import "server-only";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { dbErrorMessage, reportError } from "@/lib/db";
import { mailInfo, sendEmail, simpleMail } from "@/lib/email";
import { notifyOrg, userContact } from "@/lib/notify";
import { formatMoney } from "@/lib/pricing";
import { siteUrl } from "@/lib/env";
import { payoutBreakdown } from "@/lib/money";
import { audit } from "@/lib/audit";
import { approvalBlocker, cancelBlocker, needsDualApproval, permissionsChangeError, revokeAdminError } from "@/lib/admin-rules";
import { saveConfig } from "@/lib/config-write";
import type { ActionState } from "@/lib/action-state";
import type { MoneyApprovalKind, Profile } from "@/lib/database.types";
import { isValidIban } from "@/lib/payments/sepa";
import { AdyenRejectedError, adyenPayoutsConfig, adyenTransferKey, startAdyenPayout } from "@/lib/payments/adyen-payouts";
import { issueStrike, orgBalanceView } from "@/lib/campaign-flow";
import { toOrgGross } from "@/lib/economics";
import { sendOnce } from "@/lib/cron/run";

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

export { APPROVAL_PERMISSION } from "@/lib/admin-rules";

/**
 * Crea la petición de aprobación (sin mirar el umbral). Con `requestId`, un doble envío no crea dos (#342): la clave
 * solo es única entre peticiones pendientes o aprobadas, así que una rechazada, retirada o fallida se puede volver a
 * pedir. El mensaje del doble envío dice el estado real de la petición que ya existe.
 */
export async function requestApproval(actorId: string, kind: MoneyApprovalKind, amountCents: number, payload: Record<string, unknown>, summary: string, requestId?: string | null): Promise<ActionState> {
  const admin = createAdminClient();
  const { data, error } = await admin.from("money_approvals").insert({ kind, payload: JSON.parse(JSON.stringify(payload)), amount_cents: Math.abs(amountCents), summary, requested_by: actorId, request_id: requestId ?? null }).select("id").single();
  if (error) {
    if (error.code === "23505" && requestId) {
      const { data: existing, error: readError } = await admin.from("money_approvals").select("status").eq("request_id", requestId).in("status", ["pending", "approved"]).limit(1).maybeSingle();
      if (readError) return { error: dbErrorMessage(readError) };
      if (existing?.status === "pending") return { ok: true, duplicate: true, info: "Esa petición ya estaba registrada (doble envío): no se ha duplicado. Sigue pendiente de aprobación." };
      if (existing?.status === "approved") return { ok: true, duplicate: true, info: "Esa petición ya se aprobó y se ejecutó: no se ha duplicado." };
      // La que chocaba se acaba de decidir (rechazada, retirada o fallida): ya se puede volver a pedir.
      return { error: "Esa petición acaba de cambiar de estado. Vuelve a intentarlo." };
    }
    return { error: dbErrorMessage(error) };
  }
  await audit(actorId, "money.approval_requested", "money_approval", data.id, { kind, amount_cents: Math.abs(amountCents), summary });
  revalidatePath("/app/admin");
  revalidatePath("/app/admin/dinero");
  return { ok: true, info: "Queda pendiente de que otra persona del equipo lo apruebe (Bandeja → Aprobaciones de dinero)." };
}

/** Si el importe supera el umbral, deja la operación pendiente de otra persona y devuelve el estado para el admin. */
export async function maybeRequireApproval(actorId: string, kind: MoneyApprovalKind, amountCents: number, payload: Record<string, unknown>, summary: string, requestId?: string | null): Promise<ActionState | null> {
  const threshold = await dualApprovalThresholdCents();
  if (!needsDualApproval(threshold, amountCents)) return null;
  const r = await requestApproval(actorId, kind, amountCents, payload, summary, requestId);
  if (r.error || r.duplicate) return r;
  return { ok: true, info: `Supera ${formatMoney(threshold!)}: queda pendiente de que otra persona del equipo lo apruebe (Bandeja → Aprobaciones de dinero).` };
}

/** Quien pidió una aprobación la retira mientras siga pendiente (#319). No se mueve dinero. */
export async function cancelApproval(userId: string, id: string): Promise<ActionState> {
  const admin = createAdminClient();
  const { data: row, error } = await admin.from("money_approvals").select("id, status, requested_by, kind, summary").eq("id", id).maybeSingle();
  if (error) return { error: dbErrorMessage(error) };
  if (!row) return { error: "Esa petición no existe." };
  const blocked = cancelBlocker(row, userId);
  if (blocked) return { error: blocked };
  const { data: rows, error: upError } = await admin.from("money_approvals").update({ status: "cancelled", decided_at: new Date().toISOString(), decision_note: "Retirada por quien la pidió" }).eq("id", id).eq("status", "pending").eq("requested_by", userId).select("id");
  if (upError) return { error: dbErrorMessage(upError) };
  if (!rows?.length) return { error: "Otra persona acaba de decidir esta petición." };
  await audit(userId, "money.approval_cancelled", "money_approval", id, { kind: row.kind, summary: row.summary });
  revalidatePath("/app/admin");
  revalidatePath("/app/admin/dinero");
  return { ok: true, info: "Petición retirada: no se ha movido dinero." };
}

/** Aprueba (y ejecuta) o rechaza una petición. Nunca la misma persona que la pidió. */
export async function decideApproval(approver: { userId: string; profile: Profile }, id: string, decision: "approve" | "reject", note?: string): Promise<ActionState> {
  const admin = createAdminClient();
  const { data: row, error } = await admin.from("money_approvals").select("*").eq("id", id).maybeSingle();
  if (error) return { error: dbErrorMessage(error) };
  if (!row) return { error: "Esa petición ya no está pendiente." };
  const blocked = approvalBlocker(row, approver);
  if (blocked) return { error: blocked };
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
      ? await execPayoutStatus(approver.userId, { id: String(p.id), status: "paid", note: (p.note as string) || undefined, without_invoice: !!p.without_invoice, reference: (p.reference as string) || undefined })
      : row.kind === "payout_batch_confirm"
        ? await execConfirmPayoutBatch(approver.userId, String(p.batch_id))
        : row.kind === "payout_adyen"
          ? await execAdyenPayout(approver.userId, String(p.id))
          : row.kind === "earning"
            ? await execAddEarning(approver.userId, p as unknown as EarningInput)
            : row.kind === "org_transaction"
              ? await execOrgTransaction(approver.userId, p as unknown as OrgTxInput)
              : row.kind === "org_tx_reverse"
                ? await execReverseOrgTransaction(approver.userId, p as unknown as OrgTxReverseInput)
                : row.kind === "earning_status"
                  ? await execEarningStatus(approver.userId, p as unknown as EarningStatusInput)
                  : row.kind === "org_credit"
                    ? await execOrgCreditLimit(approver.userId, p as unknown as OrgCreditInput)
                    : row.kind === "strike_penalty"
                      ? await execStrikePenalty(approver.userId, p as unknown as StrikePenaltyInput)
                      : row.kind === "payout_batch_cancel"
                        ? await execCancelPayoutBatch(approver.userId, String(p.batch_id))
                        : row.kind === "payout_return"
                          ? await execReturnPayout(approver.userId, { id: String(p.id), reason: String(p.reason ?? "") })
                          : row.kind === "admin_permissions"
                            ? await execAdminPermissions(approver.userId, p as unknown as AdminPermissionsInput, row.requested_by)
                            : row.kind === "admin_revoke"
                              ? await execRevokeAdmin(approver.userId, String(p.id), row.requested_by)
                              : await execDualApprovalConfig(approver.userId, p as unknown as DualApprovalInput);
  const { error: resultError } = await admin.from("money_approvals").update({ status: r.error ? "failed" : "approved", result: JSON.parse(JSON.stringify(r)) }).eq("id", id);
  // Si no se guarda, una operación fallida se queda como «aprobada» (ya reclamada arriba) y no se puede volver a pedir:
  // queda al menos el rastro para corregirla a mano.
  if (resultError) reportError("aprobación de dinero: guardar el resultado", resultError, { id, failed: !!r.error });
  await audit(approver.userId, r.error ? "money.approval_failed" : "money.approval_approved", "money_approval", id, { kind: row.kind, requested_by: row.requested_by, amount_cents: row.amount_cents, error: r.error ?? null });
  return r.error ? { error: `Aprobada, pero la operación ha fallado: ${r.error}` } : { ok: true, info: `Aprobada y ejecutada. ${r.info ?? ""}`.trim() };
}

/* ---------- Cobros ---------- */

export interface PayoutInput {
  id: string;
  status: "requested" | "invoice_received" | "paid" | "rejected";
  note?: string;
  without_invoice?: boolean;
  /** Pago por PayPal (particulares): id de la operación de PayPal, obligatorio al marcarlo pagado. */
  reference?: string;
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
  // Método fijado al pedir el cobro: decide el texto del correo y guarda la referencia de PayPal.
  const { data: pm } = await admin.from("payouts").select("method, destination, bank_fee_cents").eq("id", d.id).maybeSingle();
  const viaPaypal = pm?.method === "paypal";
  if (d.status === "paid" && d.reference) {
    const { error: re } = await admin.from("payouts").update({ payment_reference: d.reference.slice(0, 120) }).eq("id", d.id);
    if (re) reportError("cobro: guardar referencia", re, { payout: d.id });
  }
  let info: string | undefined;
  // «Pedir otra factura» (factura recibida → pedido) también avisa: el creador tiene que subir una nueva.
  if (d.status === "paid" || d.status === "rejected" || d.status === "requested") {
    const { email, name } = await userContact(r.creator_id);
    if (email) {
      const b = payoutBreakdown({ amount_cents: r.amount_cents, fee_cents: r.fee_cents, fee_pct: r.amount_cents ? Math.round((r.fee_cents / r.amount_cents) * 1000) / 10 : 0, net_cents: r.net_cents, bank_fee_cents: pm?.bank_fee_cents ?? 0 });
      const net = formatMoney(b.net_cents);
      const mail =
        d.status === "paid"
          ? viaPaypal
            ? simpleMail(email, `Pago enviado por PayPal: ${net}`, `Hola ${name}, te hemos enviado ${net} por PayPal a ${pm?.destination ?? "tu cuenta"} (${b.text}).${d.reference ? ` Referencia: ${d.reference}.` : ""} Debería aparecer en tu cuenta de PayPal en unos minutos.`, undefined, "payout.paid")
            : simpleMail(email, `Pago enviado: ${net}`, `Hola ${name}, hemos hecho la transferencia de ${net} a tu cuenta (${b.text}). Suele llegar en 1–2 días laborables.`, undefined, "payout.paid")
          : d.status === "requested"
            ? simpleMail(email, `Necesitamos otra factura para tu cobro de ${net}`, `Hola ${name}, no hemos podido aceptar la factura de tu cobro de ${net}.${d.note ? ` Motivo: ${d.note}` : ""} Sube una nueva en Mi cartera y lo pagaremos en cuanto la revisemos.`, { label: "Ir a Mi cartera", href: `${siteUrl()}/app/creador/dinero` }, "payout.invoice_requested")
            : simpleMail(email, `Tu cobro de ${net} necesita cambios`, `Hola ${name}, no hemos podido procesar tu cobro de ${net}.${d.note ? ` Motivo: ${d.note}` : ""} Tu saldo vuelve a estar disponible: revisa tus datos o tu factura en Mi cartera y vuelve a pedirlo.`, undefined, "payout.rejected");
      info = mailInfo(await sendEmail(mail, { creator_id: r.creator_id, payout_id: d.id }), email);
    }
  }
  revalidatePath("/app/admin/dinero");
  revalidatePath(`/app/admin/creadores/${r.creator_id}`);
  revalidatePath("/app/creador", "layout");
  return { ok: true, info };
}

/**
 * Petición de dinero pendiente sobre un cobro («Pagado», «Pagar con Adyen» o «Transferencia devuelta»), o null.
 * Mientras exista, el cobro no se mete en una remesa, no se paga por otra vía ni se pide otra petición (E1).
 */
export async function pendingPayoutApproval(payoutId: string): Promise<{ summary: string } | null | { error: string }> {
  const { data, error } = await createAdminClient()
    .from("money_approvals")
    .select("summary")
    .eq("status", "pending")
    .in("kind", ["payout_paid", "payout_adyen", "payout_return"])
    .eq("payload->>id", payoutId)
    .limit(1)
    .maybeSingle();
  if (error) return { error: dbErrorMessage(error) };
  return data ? { summary: data.summary } : null;
}

/**
 * La transferencia de un cobro pagado ha vuelto (SEPA devuelta por el banco o Adyen): el cobro vuelve a estar
 * pendiente de pago con los mismos movimientos y sin nueva comisión (función return_payout). Avisa al creador.
 */
export interface PayoutReturnInput {
  id: string;
  reason: string;
}

export async function execReturnPayout(actorId: string, d: PayoutReturnInput): Promise<ActionState> {
  const { data, error } = await createAdminClient().rpc("return_payout", { p_payout: d.id, p_actor: actorId, p_reason: d.reason });
  if (error) return { error: dbErrorMessage(error) };
  const r = data as { creator_id: string; net_cents: number; to: string };
  let info: string | undefined;
  const { email, name } = await userContact(r.creator_id);
  if (email) {
    const net = formatMoney(r.net_cents);
    info = mailInfo(
      await sendEmail(simpleMail(email, `Tu transferencia de ${net} no ha llegado`, `Hola ${name}, el banco nos ha devuelto la transferencia de ${net} de tu cobro. Motivo: ${d.reason}. No pierdes nada: el cobro vuelve a estar pendiente de pago. Revisa tu IBAN y tus datos fiscales en Mi cartera y te lo volvemos a pagar.`, undefined, "payout.returned"), { creator_id: r.creator_id, payout_id: d.id }),
      email,
    );
  }
  revalidatePath("/app/admin/dinero");
  revalidatePath(`/app/admin/creadores/${r.creator_id}`);
  revalidatePath("/app/creador", "layout");
  return { ok: true, info: [`Transferencia devuelta: el cobro vuelve a «${r.to === "invoice_received" ? "por pagar" : "falta factura"}» con sus movimientos.`, info].filter(Boolean).join(" ") };
}

/* ---------- Remesas SEPA y pagos con Adyen (#56, #294, #299, #300) ---------- */

/** Anula una remesa (función cancel_payout_batch): sus cobros quedan libres para otra remesa o para Adyen. */
export async function execCancelPayoutBatch(actorId: string, batchId: string): Promise<ActionState> {
  const { data, error } = await createAdminClient().rpc("cancel_payout_batch", { p_batch: batchId, p_actor: actorId });
  if (error) return { error: dbErrorMessage(error) };
  revalidatePath("/app/admin/dinero");
  return { ok: true, info: `Remesa anulada: ${(data as { released: number }).released} cobro(s) vuelven a estar disponibles.` };
}

/**
 * Confirma que el banco ha ejecutado la remesa: los cobros pasan a pagados (función confirm_payout_batch) y se avisa a
 * cada creador. Los correos salen después de responder (after), uno por creador y remesa (sendOnce): una remesa con
 * cientos de cobros no hace esperar al admin y repetir la confirmación no duplica avisos.
 */
export async function execConfirmPayoutBatch(actorId: string, batchId: string): Promise<ActionState> {
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("confirm_payout_batch", { p_batch: batchId, p_actor: actorId });
  if (error) return { error: dbErrorMessage(error) };
  const r = data as { paid: number; reference: string; creators: { creator_id: string; net_cents: number }[] };
  after(async () => {
    for (const c of r.creators) {
      await sendOnce(`payout-batch-paid:${batchId}:${c.creator_id}`, async () => {
        const { email, name } = await userContact(c.creator_id);
        if (!email) return true;
        // Si falla, queda en la bandeja de correos fallidos (email_log) y se reenvía desde allí: no se reintenta aquí.
        await sendEmail(simpleMail(email, `Pago enviado: ${formatMoney(c.net_cents)}`, `Hola ${name}, hemos hecho la transferencia de ${formatMoney(c.net_cents)} a tu cuenta (remesa ${r.reference}). Suele llegar en 1–2 días laborables.`, undefined, "payout.paid"), { creator_id: c.creator_id });
        return true;
      });
    }
  });
  revalidatePath("/app/admin/dinero");
  revalidatePath("/app/creador", "layout");
  return { ok: true, info: `Remesa ${r.reference}: ${r.paid} cobro(s) marcados como pagados. Avisamos a cada creador por correo.` };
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
  const { claim, attempt } = claimed as { claim: string; attempt?: number };
  let transfer: { id: string; status: string };
  try {
    transfer = await startAdyenPayout(cfg, { amountCents: p.net_cents ?? p.amount_cents, iban: f.iban!, holderName: f.fiscal_name || c?.display_name || "Creador", reference: adyenTransferKey(p.id, attempt), description: "Ritmya · cobro" });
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
  /** Clave de idempotencia del formulario (#342): el mismo envío repetido no crea otro movimiento. */
  request_id?: string | null;
}

/**
 * Bonus o ajuste (función add_earning_once → add_earning, en una transacción). Genera la comisión de referido si
 * procede (#159). Con request_id, un doble envío devuelve «ya registrado» sin duplicar (#342).
 */
export async function execAddEarning(actorId: string, d: EarningInput): Promise<ActionState> {
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("add_earning_once", {
    p_request_id: d.request_id ?? null,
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
  const r = data as { referral: { cents: number; pct: number } | null; charged_org: boolean; duplicate?: boolean };
  if (r.duplicate) return { ok: true, duplicate: true, info: "Ese movimiento ya estaba registrado (doble envío): no se ha duplicado." };
  revalidatePath(`/app/admin/creadores/${d.creator_id}`);
  revalidatePath("/app/admin/dinero");
  revalidatePath("/app/creador", "layout");
  if (r.charged_org) revalidatePath("/app/artista", "layout");
  // Bonus, premio o ajuste a su favor: se avisa al creador (los negativos llevan su propio aviso al quitarse).
  let mail = "";
  if (d.cents > 0) {
    const { email, name } = await userContact(d.creator_id);
    if (email) {
      const what = formatMoney(d.cents);
      const why = d.description ? ` (${d.description})` : "";
      const when = d.status === "available" ? "Ya está disponible para cobrar en Mi cartera." : "Está pendiente: te avisaremos cuando esté disponible para cobrar.";
      const m =
        d.kind === "bonus"
          ? simpleMail(email, `Bonus de ${what} en tu saldo`, `Hola ${name}, te hemos añadido un bonus de ${what}${why}. ${when}`, undefined, "earning.bonus")
          : simpleMail(email, `Ajuste a tu favor: ${what}`, `Hola ${name}, hemos añadido ${what} a tu saldo${why}. ${when}`, undefined, "earning.adjustment");
      mail = mailInfo(await sendEmail(m, { creator_id: d.creator_id }), email);
    }
  }
  return { ok: true, info: ["Movimiento guardado.", r.charged_org ? "Cargado a la organización." : "", r.referral ? `Comisión de referido generada: ${formatMoney(r.referral.cents)} (${r.referral.pct} %).` : "", mail].filter(Boolean).join(" ") };
}

/* ---------- Penalizaciones (C1) ---------- */

export interface StrikePenaltyInput {
  creator_id: string;
  campaign_id?: string | null;
  reason: string;
  /** Importe de la penalización en positivo: se resta del saldo del creador. */
  cents: number;
  /** Clave de idempotencia del formulario: el mismo envío repetido no resta dos veces. */
  request_id?: string | null;
}

/** Penalización económica a un creador (función issue_strike_once): aviso + ajuste negativo en una transacción. */
export async function execStrikePenalty(actorId: string, d: StrikePenaltyInput): Promise<ActionState> {
  const r = await issueStrike(actorId, "admin", { creator_id: d.creator_id, campaign_id: d.campaign_id ?? null, kind: "penalty", reason: d.reason, amount_cents: d.cents, request_id: d.request_id ?? null });
  if (!r.ok) return { error: r.error };
  if (r.duplicate) return { ok: true, duplicate: true, info: "Esa penalización ya estaba aplicada (doble envío): no se ha duplicado." };
  if (d.campaign_id) revalidatePath(`/app/admin/campanas/${d.campaign_id}`);
  revalidatePath(`/app/admin/creadores/${d.creator_id}`);
  revalidatePath("/app/admin/dinero");
  revalidatePath("/app/creador", "layout");
  return { ok: true, info: `Penalización de ${formatMoney(d.cents)} aplicada. Lleva ${r.count} aviso(s)/penalización(es).` };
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
  // Aviso a la organización (panel y correo; los ajustes, solo en el panel). Como en Saldo y facturas: el ingreso, tal
  // cual lo pagó; el resto y el saldo, con su % de servicio dentro (toOrgGross). Sin hablar de comisiones.
  // AD10: el saldo, como en Saldo y facturas (suma de lo que enseña cada movimiento) y lo demás con el % con que se ingresó.
  const view = await shownOrgBalance(d.org_id, r.balance_cents);
  const amount = formatMoney(Math.abs(d.kind === "deposit" ? d.cents : toOrgGross(d.cents, view.pct)));
  const balance = formatMoney(view.balance);
  if (d.kind === "deposit") {
    await notifyOrg(d.org_id, `Ingreso registrado: ${amount}`, `Ritmya ha registrado un ingreso de ${amount} en vuestro saldo (${d.reason}). Saldo actual: ${balance}.`, `/app/artista/dinero?org=${d.org_id}`, { kind: "deposit", label: "Ver mi saldo" });
  } else if (d.kind === "refund") {
    await notifyOrg(d.org_id, `Devolución de ${amount}`, `Ritmya os ha devuelto ${amount} de vuestro saldo (${d.reason}). Saldo actual: ${balance}.`, `/app/artista/dinero?org=${d.org_id}`, { kind: "refund", label: "Ver mi saldo" });
  } else {
    await notifyOrg(d.org_id, `Ajuste de saldo: ${d.cents > 0 ? "+" : "−"}${amount}`, `Ritmya ha hecho un ajuste de ${d.cents > 0 ? "+" : "−"}${amount} en vuestro saldo (${d.reason}). Saldo actual: ${balance}.`, `/app/artista/dinero?org=${d.org_id}`, { kind: "adjustment", email: false });
  }
  return { ok: true, info: `Guardado.${r.fee_cents ? ` Servicio ${r.service_pct} %: ${formatMoney(r.fee_cents)}.` : ""} Saldo: ${formatMoney(r.balance_cents)}. Avisamos a la organización.` };
}

/** % de servicio de la organización, para enseñarle importes como los ve en su panel. */
async function orgServicePct(orgId: string): Promise<number> {
  const { data } = await createAdminClient().from("organizations").select("service_pct").eq("id", orgId).maybeSingle();
  return Number(data?.service_pct ?? 0);
}

/**
 * Saldo como lo ve la organización en Saldo y facturas (AD10: no recalculado con el % de hoy) y el % con que se ingresó.
 * Si no se puede calcular, el saldo neto con el % de la organización.
 */
async function shownOrgBalance(orgId: string, balanceNetCents: number): Promise<{ balance: number; pct: number }> {
  try {
    const v = await orgBalanceView(orgId);
    return { balance: v.balance, pct: v.paidInPct };
  } catch (e) {
    reportError("shownOrgBalance", e, { orgId });
    const pct = await orgServicePct(orgId);
    return { balance: toOrgGross(balanceNetCents, pct), pct };
  }
}

/** Anulación de un ingreso, devolución o ajuste con contra-asiento (función reverse_org_transaction). */
export interface OrgTxReverseInput {
  id: string;
  org_id: string;
  reason: string;
}

export async function execReverseOrgTransaction(actorId: string, d: OrgTxReverseInput): Promise<ActionState> {
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("reverse_org_transaction", { p_tx: d.id, p_actor: actorId, p_reason: d.reason });
  if (error) return { error: dbErrorMessage(error) };
  const r = data as { delta_cents: number; balance_cents: number };
  revalidatePath(`/app/admin/artistas/${d.org_id}`);
  revalidatePath("/app/artista", "layout");
  // Aviso a la organización, como los ingresos, devoluciones y ajustes (panel y correo).
  await notifyOrg(d.org_id, `Movimiento anulado`, `Ritmya ha anulado un movimiento de vuestro saldo (${d.reason}). Saldo actual: ${formatMoney((await shownOrgBalance(d.org_id, r.balance_cents)).balance)}.`, `/app/artista/dinero?org=${d.org_id}`, { kind: "adjustment", label: "Ver mi saldo" });
  return { ok: true, info: `Anulado (${r.delta_cents > 0 ? "+" : ""}${formatMoney(r.delta_cents)}). Saldo: ${formatMoney(r.balance_cents)}. Avisamos a la organización.` };
}

/** Crédito permitido de una organización (saldo negativo que admite al pagar vídeos y bonus) (#316). */
export interface OrgCreditInput {
  org_id: string;
  cents: number;
}

export async function execOrgCreditLimit(actorId: string, d: OrgCreditInput): Promise<ActionState> {
  const admin = createAdminClient();
  const { data: before, error: readError } = await admin.from("organizations").select("credit_limit_cents").eq("id", d.org_id).maybeSingle();
  if (readError) return { error: dbErrorMessage(readError) };
  if (!before) return { error: "Organización no encontrada." };
  const { error } = await admin.from("organizations").update({ credit_limit_cents: d.cents }).eq("id", d.org_id);
  if (error) return { error: dbErrorMessage(error) };
  await audit(actorId, "org.credit_limit", "organization", d.org_id, { before: { credit_limit_cents: before.credit_limit_cents }, after: { credit_limit_cents: d.cents } });
  revalidatePath(`/app/admin/artistas/${d.org_id}`);
  revalidatePath("/app/artista", "layout");
  return { ok: true, info: d.cents ? `Crédito permitido: ${formatMoney(d.cents)}.` : "Sin crédito: la organización solo puede gastar su saldo." };
}

/* ---------- Movimientos del creador: cambio de estado ---------- */

export interface EarningStatusInput {
  id: string;
  status: "pending" | "available" | "cancelled";
  reason?: string | null;
}

/**
 * Cambia el estado de un movimiento (función set_earning_status): no si está en un cobro o pagado; cancelar un
 * vídeo aprobado devuelve el cargo a la organización; el referido sigue al origen. Avisa al creador (#160).
 */
export async function execEarningStatus(actorId: string, d: EarningStatusInput): Promise<ActionState> {
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("set_earning_status", { p_earning: d.id, p_status: d.status, p_actor: actorId, p_reason: d.reason || null });
  if (error) return { error: dbErrorMessage(error) };
  const r = data as { creator_id: string; amount_cents: number; charge_reversed_cents: number; video_cancelled: boolean; referral: string | null };
  const notes: string[] = [];
  if (d.status !== "available") {
    const { email, name } = await userContact(r.creator_id);
    if (email) {
      const what = formatMoney(Math.abs(r.amount_cents));
      const mail =
        d.status === "cancelled"
          ? simpleMail(email, "Movimiento cancelado en tu saldo", `Hola ${name}, hemos cancelado un movimiento de ${what} de tu saldo.${d.reason ? ` Motivo: ${d.reason}.` : ""} Si tienes dudas, escríbenos desde Ayuda.`, undefined, "earning.cancelled")
          : simpleMail(email, "Movimiento retenido", `Hola ${name}, hemos dejado en pendiente un movimiento de ${what} de tu saldo.${d.reason ? ` Motivo: ${d.reason}.` : ""} Te avisaremos cuando esté disponible.`, undefined, "earning.pending");
      notes.push(mailInfo(await sendEmail(mail, { creator_id: r.creator_id, earning_id: d.id }), email));
    }
  }
  revalidatePath(`/app/admin/creadores/${r.creator_id}`);
  revalidatePath("/app/admin/dinero", "layout");
  revalidatePath("/app/creador", "layout");
  if (r.charge_reversed_cents) revalidatePath("/app/artista", "layout");
  notes.unshift(
    ...[
      r.charge_reversed_cents ? `Devueltos ${formatMoney(r.charge_reversed_cents)} a la organización.` : "",
      r.video_cancelled ? "El vídeo queda anulado." : "",
      r.referral === "updated" ? "Su comisión de referido sigue el mismo estado." : r.referral === "locked" ? "Ojo: la comisión de referido derivada ya está en un cobro o pagada; corrígela con un ajuste." : "",
    ].filter(Boolean),
  );
  return { ok: true, info: notes.join(" ") || undefined };
}

/* ---------- Configuración de la doble aprobación (#319) ---------- */

export interface DualApprovalInput {
  /** Importe en euros a partir del cual hace falta otra persona; null = desactivada. */
  eur: number | null;
}

/* ---------- Permisos de un admin pendientes de aprobación (S3-1) ---------- */

export interface AdminPermissionsInput {
  /** Admin al que se le cambian los permisos. */
  id: string;
  /** Permisos que tenía al pedirlo (null = todos): si han cambiado desde entonces, no se aplica. */
  before: string[] | null;
  /** Permisos nuevos (null = todos). */
  next: string[] | null;
}

const samePerms = (a: string[] | null, b: string[] | null) => (a == null || b == null ? a === b : JSON.stringify([...a].sort()) === JSON.stringify([...b].sort()));

/** Aplica un cambio de permisos (directo o al aprobarlo otra persona) con las mismas comprobaciones que al pedirlo. */
export async function execAdminPermissions(actorId: string, d: AdminPermissionsInput, requestedBy?: string): Promise<ActionState> {
  const admin = createAdminClient();
  const [{ data: admins, error }, threshold] = await Promise.all([admin.from("profiles").select("id, admin_permissions").eq("role", "admin").eq("status", "active"), dualApprovalThresholdCents()]);
  if (error) return { error: dbErrorMessage(error) };
  const target = admins?.find((a) => a.id === d.id);
  if (!target) return { error: "Ese usuario no es un admin activo." };
  if (!samePerms(target.admin_permissions, d.before)) return { error: "Los permisos de esa persona han cambiado desde que se pidió: vuelve a pedirlo." };
  const blocked = permissionsChangeError(admins ?? [], d.id, d.next, threshold != null);
  if (blocked) return { error: blocked };
  const { error: upError } = await admin.from("profiles").update({ admin_permissions: d.next }).eq("id", d.id).eq("role", "admin");
  if (upError) return { error: dbErrorMessage(upError) };
  await audit(actorId, "admin.permissions", "profile", d.id, { before: { admin_permissions: target.admin_permissions }, after: { admin_permissions: d.next }, ...(requestedBy ? { requested_by: requestedBy } : {}) });
  revalidatePath("/app/admin/equipo");
  return { ok: true, info: "Permisos guardados." };
}

/**
 * Revoca a un admin (directo o al aprobarlo otra persona) con las mismas comprobaciones que al pedirlo: marca
 * app_metadata.admin_revoked (ADMIN_EMAILS no lo vuelve a promocionar), le quita el rol y los permisos y le deja una
 * ficha de creador vacía, como indica el README (Administradores).
 */
export async function execRevokeAdmin(actorId: string, targetId: string, requestedBy?: string): Promise<ActionState> {
  const admin = createAdminClient();
  const [{ data: admins, error }, threshold] = await Promise.all([admin.from("profiles").select("id, admin_permissions").eq("role", "admin").eq("status", "active"), dualApprovalThresholdCents()]);
  if (error) return { error: dbErrorMessage(error) };
  const blocked = revokeAdminError(admins ?? [], requestedBy ?? actorId, targetId, threshold != null);
  if (blocked) return { error: blocked };
  const target = admins!.find((a) => a.id === targetId)!;
  const { data: authUser, error: authError } = await admin.auth.admin.getUserById(targetId);
  if (authError) return { error: dbErrorMessage(authError) };
  const { error: metaError } = await admin.auth.admin.updateUserById(targetId, { app_metadata: { ...(authUser.user?.app_metadata ?? {}), admin_revoked: true, role: "creator" } });
  if (metaError) return { error: dbErrorMessage(metaError) };
  const { error: upError } = await admin.from("profiles").update({ role: "creator", admin_permissions: null }).eq("id", targetId).eq("role", "admin");
  if (upError) return { error: dbErrorMessage(upError) };
  const { error: cError } = await admin.from("creators").upsert({ user_id: targetId }, { onConflict: "user_id", ignoreDuplicates: true });
  if (cError) reportError("revocar admin: ficha de creador", cError, { targetId });
  await audit(actorId, "admin.revoked", "profile", targetId, { before: { role: "admin", admin_permissions: target.admin_permissions }, after: { role: "creator" }, ...(requestedBy ? { requested_by: requestedBy } : {}) });
  revalidatePath("/app/admin/equipo");
  return { ok: true, info: "Admin revocado: ya no puede entrar en el admin (ADMIN_EMAILS no lo volverá a promocionar). Quita también su email de ADMIN_EMAILS si estaba." };
}

export async function execDualApprovalConfig(actorId: string, d: DualApprovalInput): Promise<ActionState> {
  const r = await saveConfig("admin.security", { dual_approval_above_eur: d.eur }, actorId, { description: "Seguridad del admin: doble aprobación de pagos y ajustes", revalidate: [["/app/admin/equipo", "page"], ["/app/admin/dinero", "page"]] });
  if (!r.ok) return { error: r.error };
  return { ok: true, info: d.eur ? `Doble aprobación a partir de ${formatMoney(Math.round(d.eur * 100))}.` : "Doble aprobación desactivada." };
}
