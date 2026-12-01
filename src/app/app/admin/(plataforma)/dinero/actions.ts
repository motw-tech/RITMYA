"use server";
import { recomputeCreatorPrice } from "@/lib/metrics";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { accountLinkMail, mailInfo, sendEmail, simpleMail } from "@/lib/email";
import { formatMoney } from "@/lib/pricing";
import { dbErrorMessage, reportError } from "@/lib/db";
import { audit } from "@/lib/audit";
import { madridYmd } from "@/lib/dates";
import { userContact } from "@/lib/notify";
import { removeUpload, verifyUpload } from "@/lib/creator/server";
import { permissionError } from "@/lib/admin-permissions";
import { cancelApproval, decideApproval, execAddEarning, execEarningStatus, execPayoutStatus, execReturnPayout, maybeRequireApproval, pendingPayoutApproval } from "@/lib/money-ops";
import { parseCountryShares } from "@/lib/countries";
import { invalid, optionalInt, optionalNumber, requiredNumber, uuid, z } from "@/lib/validation";
import type { ActionState } from "@/lib/action-state";

/** Por encima de este importe, un movimiento manual pide confirmación explícita (#161). */
const CONFIRM_ABOVE_CENTS = 100_000;

/* ---------- Movimientos (ganancias) ---------- */
const earningSchema = z.object({
  creator_id: uuid(),
  // Solo bonus y ajustes: un "vídeo aprobado" solo nace al aprobar un vídeo real de una campaña (#161).
  kind: z.enum(["bonus", "adjustment"]),
  amount_eur: requiredNumber(z.number().min(-10000).max(10000)),
  campaign_id: z.union([z.literal(""), uuid()]).optional(),
  cost_bearer: z.enum(["org", "viralizamos"]).optional(),
  sound: z.string().trim().max(120).optional(),
  description: z.string().trim().max(300).optional(),
  status: z.enum(["pending", "available"]).default("available"),
  confirmed: z.string().optional(),
  // Clave de idempotencia generada en el formulario (#342).
  request_id: uuid().optional(),
});
const EARNING_LABELS = { creator_id: "Creador", amount_eur: "Importe", campaign_id: "Campaña", description: "Motivo" };

/**
 * Añade un bonus o un ajuste. Pide confirmación con importes altos o si deja el disponible en negativo, y por
 * encima del umbral de doble aprobación queda pendiente de otra persona (#264).
 */
export async function addEarning(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "money.adjust");
  if (denied) return { error: denied };
  const p = earningSchema.safeParse(Object.fromEntries(formData));
  if (!p.success) return invalid(p.error, EARNING_LABELS);
  const d = p.data;
  const cents = Math.round(d.amount_eur * 100);
  if (!cents) return { error: "El importe no puede ser 0.", fieldErrors: { amount_eur: "No puede ser 0." } };
  if (d.kind === "adjustment" && (d.description ?? "").length < 3) return { error: "En un ajuste el motivo es obligatorio: el creador lo ve en sus movimientos.", fieldErrors: { description: "Obligatorio en ajustes." } };
  if (d.kind === "bonus" && d.campaign_id && !d.cost_bearer) return { error: "Indica quién paga el bonus: la organización (se le carga) o Ritmya." };
  const admin = createAdminClient();
  const { name } = await userContact(d.creator_id);
  if (!d.confirmed) {
    // Confirmaciones: importe alto o un ajuste negativo que deja el disponible del creador por debajo de 0.
    const { data: summary, error } = await admin.rpc("creator_money_summary", { p_creator: d.creator_id });
    if (error) return { error: dbErrorMessage(error) };
    const available = (summary as { available_cents?: number } | null)?.available_cents ?? 0;
    if (Math.abs(cents) >= CONFIRM_ABOVE_CENTS) return { confirm: `Vas a ${cents > 0 ? "añadir" : "quitar"} ${formatMoney(Math.abs(cents))} a ${name}. ¿Seguro?` };
    if (cents < 0 && available + cents < 0) return { confirm: `El disponible de ${name} quedará en ${formatMoney(available + cents)} (ahora ${formatMoney(available)}). ¿Seguro?` };
  }
  const input = { creator_id: d.creator_id, kind: d.kind, cents, campaign_id: d.campaign_id || null, cost_bearer: d.cost_bearer ?? null, sound: d.sound || null, description: d.description || null, status: d.status, request_id: d.request_id ?? null };
  const pending = await maybeRequireApproval(s.userId, "earning", cents, input, `${d.kind === "bonus" ? "Premio" : "Ajuste"} de ${formatMoney(cents)} a ${name}${d.description ? ` (${d.description})` : ""}`, d.request_id);
  if (pending) return pending;
  return execAddEarning(s.userId, input);
}

/**
 * Cambia el estado de un movimiento (función set_earning_status): no si está en un cobro o pagado; cancelar un
 * vídeo aprobado devuelve el cargo a la organización; el referido sigue al origen. Avisa al creador (#160).
 * El dueño sale del propio movimiento (lo devuelve la función), no del formulario (#157).
 */
export async function setEarningStatus(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "money.adjust");
  if (denied) return { error: denied };
  const p = z.object({ id: uuid(), status: z.enum(["pending", "available", "cancelled"]), reason: z.string().trim().max(300).optional() }).safeParse(Object.fromEntries(formData));
  if (!p.success) return invalid(p.error, { reason: "Motivo" });
  if (p.data.status === "cancelled" && (p.data.reason ?? "").length < 3) return { error: "Escribe el motivo de la cancelación: lo recibe el creador.", fieldErrors: { reason: "Obligatorio." } };
  // Cambiar el estado mueve el mismo dinero que el movimiento (cancelar un ajuste negativo lo devuelve al
  // disponible): por encima del umbral, doble aprobación como al crearlo (#318).
  const { data: e, error: readError } = await createAdminClient().from("earnings").select("creator_id, amount_cents, kind, status").eq("id", p.data.id).maybeSingle();
  if (readError) return { error: dbErrorMessage(readError) };
  if (!e) return { error: "Movimiento no encontrado." };
  const input = { id: p.data.id, status: p.data.status, reason: p.data.reason || null };
  const { name } = await userContact(e.creator_id);
  const verb = p.data.status === "cancelled" ? "Cancelar" : p.data.status === "pending" ? "Dejar en pendiente" : "Dejar disponible";
  const pending = await maybeRequireApproval(s.userId, "earning_status", e.amount_cents, input, `${verb} un movimiento de ${formatMoney(e.amount_cents)} de ${name}${p.data.reason ? ` (${p.data.reason})` : ""}`);
  if (pending) return pending;
  return execEarningStatus(s.userId, input);
}

/* ---------- Cobros ---------- */
/**
 * Cambia el estado de un cobro (máquina de estados de set_payout_status). Exige el permiso «Pagar cobros» y, para
 * pagar por encima del umbral, la aprobación de otra persona (#264).
 */
export async function setPayoutStatus(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const s = await requireRole("admin");
  const p = z.object({ id: uuid(), status: z.enum(["requested", "invoice_received", "paid", "rejected"]), note: z.string().trim().max(300).optional(), without_invoice: z.string().optional(), reference: z.string().trim().max(120).optional() }).safeParse(Object.fromEntries(formData));
  if (!p.success) return invalid(p.error, { note: "Nota" });
  // Todo el ciclo del cobro (factura recibida, pedir otra factura, pagar, rechazar) es de quien paga los cobros.
  const denied = permissionError(s.profile, "money.pay");
  if (denied) return { error: denied };
  if (p.data.status === "rejected" && (p.data.note ?? "").length < 3) return { error: "Escribe el motivo del rechazo en la nota: lo recibe el creador.", fieldErrors: { note: "Obligatoria para rechazar." } };
  // «Pedir otra factura»: el creador recibe la nota por correo para saber qué corregir (set_payout_status también la exige).
  if (p.data.status === "requested" && (p.data.note ?? "").length < 3) return { error: "Escribe en la nota qué falla en la factura: se la enviamos al creador.", fieldErrors: { note: "Obligatoria para pedir otra factura." } };
  const input = { id: p.data.id, status: p.data.status, note: p.data.note, without_invoice: p.data.without_invoice === "1", reference: p.data.reference || undefined };
  // Rechazar o devolver a «falta factura» un cobro con un pago pendiente de aprobación dejaría la petición colgando
  // (y al aprobarse pagaría un cobro rechazado): primero hay que decidirla o retirarla.
  if (p.data.status === "rejected" || p.data.status === "requested") {
    const waiting = await pendingPayoutApproval(p.data.id);
    if (waiting && "error" in waiting) return { error: waiting.error };
    if (waiting) return { error: `Este cobro tiene una aprobación pendiente: «${waiting.summary}». Decídela o retírala en «Aprobaciones de dinero pendientes» antes de cambiar su estado.` };
  }
  if (p.data.status === "paid") {
    const admin = createAdminClient();
    const { data: payout, error } = await admin.from("payouts").select("creator_id, amount_cents, net_cents, status, invoice_path, batch_id, transfer_provider_ref, method").eq("id", p.data.id).maybeSingle();
    if (error) return { error: dbErrorMessage(error) };
    if (!payout) return { error: "Cobro no encontrado." };
    // En una remesa abierta o con la transferencia de Adyen iniciándose no se pide otro pago (E1).
    if (payout.batch_id) {
      const { data: b } = await admin.from("payout_batches").select("reference, status").eq("id", payout.batch_id).maybeSingle();
      if (b && b.status !== "cancelled") return { error: `Este cobro está en la remesa SEPA ${b.reference}: se marca como pagado al confirmar la remesa.` };
    }
    if (payout.transfer_provider_ref?.startsWith("pending:")) return { error: "Se está iniciando una transferencia con Adyen para este cobro. Espera unos minutos y recarga." };
    const waiting = await pendingPayoutApproval(p.data.id);
    if (waiting && "error" in waiting) return { error: waiting.error };
    if (waiting) return { error: `Este cobro ya tiene una petición pendiente de aprobación: «${waiting.summary}». Espera a que se decida.` };
    // PayPal (particulares): sin factura, pero con la referencia de la operación para poder rastrear el pago.
    if (payout.method === "paypal") {
      if (!input.reference || input.reference.length < 4) return { error: "Escribe la referencia de la operación de PayPal.", fieldErrors: { reference: "Obligatoria para pagos por PayPal." } };
      input.without_invoice = true;
    } else if (!payout.invoice_path && !input.without_invoice) {
      return payout.status === "invoice_received"
        ? { error: "La factura no está subida.", confirm: "La factura llegó por email y no está subida aquí (puedes subirla en su nombre). ¿Pagarlo igualmente? Quedará registrado sin archivo." }
        : { error: "Este cobro no tiene factura.", confirm: "Este cobro no tiene factura. ¿Pagarlo igualmente? Quedará registrado." };
    }
    const net = payout.net_cents ?? payout.amount_cents;
    const { name } = await userContact(payout.creator_id);
    const pending = await maybeRequireApproval(s.userId, "payout_paid", net, input, `Pagar ${formatMoney(net)} a ${name}${payout.method === "paypal" ? ` por PayPal (ref. ${input.reference})` : input.without_invoice ? " (sin factura)" : ""}`);
    if (pending) return pending;
  }
  return execPayoutStatus(s.userId, input);
}

const INVOICE_TYPES: Record<string, string> = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png" };

/** Cobro abierto que admite factura y su creador (lo vuelve a comprobar attach_payout_invoice). */
async function invoicePayout(id: string): Promise<{ creatorId: string } | { error: string }> {
  if (!uuid().safeParse(id).success) return { error: "Datos no válidos." };
  const { data, error } = await createAdminClient().from("payouts").select("creator_id, status, batch_id, transfer_provider_ref").eq("id", id).maybeSingle();
  if (error) return { error: dbErrorMessage(error) };
  if (!data) return { error: "Cobro no encontrado." };
  if (!["requested", "invoice_received"].includes(data.status) || data.batch_id || data.transfer_provider_ref) return { error: "Este cobro ya no admite factura." };
  return { creatorId: data.creator_id };
}

/**
 * Factura de un creador subida por Ritmya (auditoría 14/11/2026: desde el admin se puede hacer todo). Se sube a la
 * carpeta del creador con una URL firmada, igual que si la subiera él.
 */
export async function prepareCreatorInvoice(payoutId: string, file: { size: number; type: string }): Promise<{ ok: true; path: string; token: string } | { ok: false; error: string }> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "money.pay");
  if (denied) return { ok: false, error: denied };
  const ext = INVOICE_TYPES[file?.type];
  if (!ext) return { ok: false, error: "Sube un PDF, JPG o PNG." };
  if (!Number.isFinite(file.size) || file.size <= 0 || file.size > 20 * 1024 * 1024) return { ok: false, error: "La factura puede pesar como máximo 20 MB." };
  const p = await invoicePayout(payoutId);
  if ("error" in p) return { ok: false, error: p.error };
  const path = `${p.creatorId}/facturas/${Date.now()}-${crypto.randomUUID().slice(0, 8)}.${ext}`;
  const { data, error } = await createAdminClient().storage.from("privado").createSignedUploadUrl(path);
  if (error || !data) return { ok: false, error: "No se ha podido preparar la subida. Inténtalo de nuevo." };
  return { ok: true, path, token: data.token };
}

export async function attachCreatorInvoice(payoutId: string, path: string, invoiceNumber?: string): Promise<ActionState> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "money.pay");
  if (denied) return { error: denied };
  const number = String(invoiceNumber ?? "").trim().slice(0, 60);
  const admin = createAdminClient();
  // Lo subido que no llega a adjuntarse se borra (si no, queda huérfano en la carpeta del creador), salvo que ya sea la
  // factura de este u otro cobro (doble envío, o un archivo que ya justifica otro cobro: auditoría 25/11/2026).
  const discard = (creatorId: string) => removeUpload("invoice", creatorId, typeof path === "string" ? path : null);
  const p = await invoicePayout(payoutId);
  if ("error" in p) {
    const { data: owner } = uuid().safeParse(payoutId).success ? await admin.from("payouts").select("creator_id").eq("id", payoutId).maybeSingle() : { data: null };
    if (owner) await discard(owner.creator_id);
    return { error: p.error };
  }
  const bad = await verifyUpload("invoice", p.creatorId, String(path ?? ""));
  if (bad) {
    await discard(p.creatorId);
    return { error: bad };
  }
  const { data, error } = await admin.rpc("attach_payout_invoice", { p_payout: payoutId, p_creator: p.creatorId, p_path: path, p_number: number || null });
  if (error) {
    await discard(p.creatorId);
    return { error: dbErrorMessage(error) };
  }
  // La factura sustituida se borra solo si ya no la usa ningún cobro.
  const previous = (data as { previous_path: string | null }).previous_path;
  if (previous) await removeUpload("invoice", p.creatorId, previous);
  await audit(s.userId, "payout.invoice_by_admin", "payout", payoutId, { path, number: number || null, previous });
  revalidatePath("/app/admin/dinero");
  return { ok: true, info: "Factura adjuntada al cobro." };
}

/**
 * Transferencia devuelta (E3): el banco o Adyen devuelve el pago de un cobro ya pagado. El cobro vuelve a estar
 * pendiente de pago con los mismos movimientos (sin nueva comisión) y se avisa al creador. Exige «Pagar cobros» y,
 * por encima del umbral, la aprobación de otra persona.
 */
export async function returnPayout(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "money.pay");
  if (denied) return { error: denied };
  const p = z.object({ id: uuid(), reason: z.string().trim().min(3, "Escribe qué ha pasado con la transferencia: lo recibe el creador.").max(300) }).safeParse(Object.fromEntries(formData));
  if (!p.success) return invalid(p.error, { reason: "Motivo" });
  const { data: payout, error } = await createAdminClient().from("payouts").select("creator_id, amount_cents, net_cents, status").eq("id", p.data.id).maybeSingle();
  if (error) return { error: dbErrorMessage(error) };
  if (!payout) return { error: "Cobro no encontrado." };
  if (payout.status !== "paid") return { error: "Solo se puede marcar como devuelta la transferencia de un cobro pagado." };
  const waiting = await pendingPayoutApproval(p.data.id);
  if (waiting && "error" in waiting) return { error: waiting.error };
  if (waiting) return { error: `Este cobro ya tiene una petición pendiente de aprobación: «${waiting.summary}».` };
  const net = payout.net_cents ?? payout.amount_cents;
  const { name } = await userContact(payout.creator_id);
  const input = { id: p.data.id, reason: p.data.reason };
  const pending = await maybeRequireApproval(s.userId, "payout_return", net, input, `Transferencia devuelta: ${formatMoney(net)} de ${name} vuelven a estar pendientes de pago (${p.data.reason})`);
  if (pending) return pending;
  return execReturnPayout(s.userId, input);
}

/** Aprueba o rechaza una operación pendiente de doble aprobación (#264). */
export async function decideMoneyApproval(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const s = await requireRole("admin");
  const p = z.object({ id: uuid(), decision: z.enum(["approve", "reject", "cancel"]), note: z.string().trim().max(300).optional() }).safeParse(Object.fromEntries(formData));
  if (!p.success) return invalid(p.error);
  // «Retirar»: solo quien la pidió (#319).
  const r = p.data.decision === "cancel" ? await cancelApproval(s.userId, p.data.id) : await decideApproval(s, p.data.id, p.data.decision, p.data.note);
  revalidatePath("/app/admin");
  revalidatePath("/app/admin/dinero", "layout");
  return r;
}

/**
 * URL firmada (5 min; 60 min para vídeos y grabaciones) de un archivo del bucket privado. Solo facturas (de cobros y de organizaciones), grabaciones
 * de estadísticas y vídeos de campaña; cada consulta queda en el registro (#157, #158).
 */
const PRIVATE_PREFIXES = [/^[0-9a-f-]{36}\/(facturas|stats|videos)\/[^/]+$/i, /^orgs\/[0-9a-f-]{36}\/facturas\/[^/]+$/i];

export async function signedPrivateUrl(path: string): Promise<string | null> {
  const s = await requireRole("admin");
  const p = z.string().max(400).refine((x) => !x.includes("..") && PRIVATE_PREFIXES.some((re) => re.test(x))).safeParse(path);
  if (!p.success) {
    reportError("signedPrivateUrl: ruta no permitida", new Error(String(path).slice(0, 200)));
    return null;
  }
  // Facturas (datos fiscales): el mismo permiso que la exportación contable. Vídeos y grabaciones, cualquier admin.
  if (/\/facturas\//.test(p.data) && permissionError(s.profile, "money.pay") && permissionError(s.profile, "money.adjust")) return null;
  const admin = createAdminClient();
  // Vídeos y grabaciones: 60 min para poder verlos enteros; facturas: 5 min.
  const { data, error } = await admin.storage.from("privado").createSignedUrl(p.data, /\/(videos|stats)\//.test(p.data) ? 3600 : 300);
  if (error) reportError("signedPrivateUrl", error, { path: p.data });
  await audit(s.userId, "admin.private_file", "storage", p.data, { path: p.data, ok: !!data?.signedUrl });
  return data?.signedUrl ?? null;
}

/* ---------- Estadísticas ---------- */
const pct = optionalNumber(z.number().min(0).max(100));
const statsSchema = z
  .object({
    id: uuid(),
    status: z.enum(["pending", "reviewed", "rejected"]),
    admin_note: z.string().trim().max(300).optional(),
    views_30d: optionalInt(0, 10_000_000_000),
    female_pct: pct,
    male_pct: pct,
    age_13_17: pct,
    age_18_24: pct,
    age_25_34: pct,
    age_35_44: pct,
    age_45: pct,
    countries: z.string().trim().max(300).optional(), // "ES 62, MX 12, AR 8"
    audience_country: z.string().trim().max(10).optional(),
    // Views medias por vídeo para actualizar la cuenta de TikTok y el sugerido (#176).
    account_median: optionalInt(0, 1_000_000_000),
    apply_to_account: z.literal("1").optional(),
    // Periodo de las estadísticas: lo fija el equipo al revisar (el creador ya no lo escribe, #116).
    period_start: z.preprocess((v) => (v === "" || v == null ? undefined : v), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha no válida.").optional()),
    period_end: z.preprocess((v) => (v === "" || v == null ? undefined : v), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha no válida.").optional()),
  })
  .refine((d) => !d.period_start || !d.period_end || d.period_start <= d.period_end, { message: "El periodo termina antes de empezar.", path: ["period_end"] })
  // Margen de ±1 punto por redondeos (#164).
  .refine((d) => (d.female_pct ?? 0) + (d.male_pct ?? 0) <= 101, { message: "Mujeres + hombres no puede pasar de 100 %.", path: ["male_pct"] })
  .refine((d) => [d.age_13_17, d.age_18_24, d.age_25_34, d.age_35_44, d.age_45].reduce<number>((a, b) => a + (b ?? 0), 0) <= 101, { message: "Los tramos de edad suman más de 100 %.", path: ["age_45"] });

const STATS_LABELS = { period_start: "Desde", period_end: "Hasta", views_30d: "Views 30 días", female_pct: "Mujeres", male_pct: "Hombres", age_45: "Edades", countries: "Países", account_median: "Views medias por vídeo" };

export async function reviewStats(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "platform.manage");
  if (denied) return { error: denied };
  const p = statsSchema.safeParse(Object.fromEntries(formData));
  if (!p.success) return invalid(p.error, STATS_LABELS);
  const d = p.data;
  const admin = createAdminClient();
  const { data: row, error: readError } = await admin.from("stats_uploads").select("creator_id, status, audience, created_at, period_start, period_end").eq("id", d.id).maybeSingle();
  if (readError) return { error: dbErrorMessage(readError) };
  if (!row) return { error: "No encontrado" };

  // Rechazar exige el motivo: el creador lo recibe para saber qué volver a grabar (#343).
  if (d.status === "rejected" && (d.admin_note ?? "").length < 3) return { error: "Escribe el motivo del rechazo: se lo enviamos al creador.", fieldErrors: { admin_note: "Obligatorio para rechazar (mínimo 3 caracteres)." } };
  // Rechazar o volver a pendiente no toca la audiencia guardada (#164).
  if (d.status !== "reviewed") {
    const { error } = await admin.from("stats_uploads").update({ status: d.status, admin_note: d.admin_note || null }).eq("id", d.id);
    if (error) return { error: dbErrorMessage(error) };
    await audit(s.userId, `stats.${d.status}`, "stats_upload", d.id, { creator_id: row.creator_id, before: { status: row.status }, after: { status: d.status }, note: d.admin_note || null });
    let info: string | undefined;
    if (d.status === "rejected") {
      const { email, name } = await userContact(row.creator_id);
      if (email) info = mailInfo(await sendEmail(simpleMail(email, "Necesitamos otra grabación de tus estadísticas", `Hola ${name}, no hemos podido validar la grabación que subiste.${d.admin_note ? ` Motivo: ${d.admin_note}` : ""} Vuelve a grabarla desde Análisis de TikTok (últimos 30 días, Visión general y Espectadores) y súbela en Estadísticas.`, undefined, "stats.rejected"), { creator_id: row.creator_id }), email);
    }
    revalidatePath("/app/admin/estadisticas");
    revalidatePath(`/app/admin/creadores/${row.creator_id}`);
    return { ok: true, info };
  }

  // Antes de guardar nada: «Aplicar views a la cuenta» marcada sin cifra: se dice en lugar de ignorarla en silencio.
  if (d.apply_to_account && d.account_median == null) return { error: "Para aplicar las views a la cuenta, escribe las views medias por vídeo.", fieldErrors: { account_median: "Obligatorio si marcas «Aplicar a la cuenta»." } };
  const countries = parseCountryShares(d.countries ?? "");
  if (!countries.ok) return { error: `Países: ${countries.errors.join(" ")}`, fieldErrors: { countries: countries.errors.join(" ") } };
  const total = Object.values(countries.shares).reduce((a, b) => a + b, 0);
  if (total > 101) return { error: `Los países suman ${total.toLocaleString("es-ES")} %: no puede pasar de 100 %.`, fieldErrors: { countries: "La suma pasa de 100 %." } };
  const ages: Record<string, number> = {};
  if (d.age_13_17 != null) ages["13-17"] = d.age_13_17;
  if (d.age_18_24 != null) ages["18-24"] = d.age_18_24;
  if (d.age_25_34 != null) ages["25-34"] = d.age_25_34;
  if (d.age_35_44 != null) ages["35-44"] = d.age_35_44;
  if (d.age_45 != null) ages["45+"] = d.age_45;
  const audience = { views_30d: d.views_30d, female_pct: d.female_pct, male_pct: d.male_pct, ages: Object.keys(ages).length ? ages : undefined, countries: Object.keys(countries.shares).length ? countries.shares : undefined };
  // Sin fechas, los 30 días anteriores a la subida (lo que pide grabar el panel del creador).
  const periodEnd = d.period_end ?? row.period_end ?? madridYmd(row.created_at);
  const periodStart = d.period_start ?? row.period_start ?? new Date(new Date(`${periodEnd}T00:00:00Z`).getTime() - 29 * 86_400_000).toISOString().slice(0, 10);
  if (periodStart > periodEnd) return { error: "El periodo termina antes de empezar.", fieldErrors: { period_end: "Anterior al inicio." } };
  const { error } = await admin
    .from("stats_uploads")
    .update({ status: "reviewed", admin_note: d.admin_note || null, audience: JSON.parse(JSON.stringify(audience)), period_start: periodStart, period_end: periodEnd, reviewed_by: s.userId, reviewed_at: new Date().toISOString() })
    .eq("id", d.id);
  if (error) return { error: dbErrorMessage(error) };

  const info: string[] = [];
  const { data: creator } = await admin.from("creators").select("audience_country").eq("user_id", row.creator_id).maybeSingle();
  let recompute = false;
  // Solo si de verdad cambia el país (el selector viene en «no cambiar») (#166).
  if (d.audience_country && d.audience_country !== creator?.audience_country) {
    const { error: e } = await admin.from("creators").update({ audience_country: d.audience_country }).eq("user_id", row.creator_id);
    if (e) return { error: dbErrorMessage(e) };
    recompute = true;
    info.push(`Audiencia principal: ${creator?.audience_country ?? "—"} → ${d.audience_country}.`);
  }
  // «Aplicar views a la cuenta»: las views validadas actualizan la métrica de TikTok (#176).
  if (d.apply_to_account && d.account_median != null) {
    const { data: acc, error: e } = await admin.from("creator_accounts").select("id, median_views_30d").eq("creator_id", row.creator_id).eq("platform", "tiktok").maybeSingle();
    if (e) return { error: dbErrorMessage(e) };
    if (!acc) info.push("No tiene cuenta de TikTok: no se ha actualizado ninguna cuenta.");
    else {
      const { error: ue } = await admin.from("creator_accounts").update({ median_views_30d: d.account_median, measured_at: new Date().toISOString() }).eq("id", acc.id);
      if (ue) return { error: dbErrorMessage(ue) };
      await audit(s.userId, "creator.account_update", "creator", row.creator_id, { account_id: acc.id, source: "stats_upload", stats_upload: d.id, before: { median_views_30d: acc.median_views_30d }, after: { median_views_30d: d.account_median } });
      recompute = true;
      info.push(`Views medias de TikTok: ${acc.median_views_30d ?? "—"} → ${d.account_median}.`);
    }
  }
  if (recompute) {
    const { recomputeCreatorPrice } = await import("@/lib/metrics");
    try {
      const sug = await recomputeCreatorPrice(row.creator_id);
      info.push(`Sugerido: ${formatMoney(sug)}.`);
    } catch (e) {
      info.push(`No se pudo recalcular el sugerido (${e instanceof Error ? e.message : "error"}).`);
    }
  }
  await audit(s.userId, "stats.reviewed", "stats_upload", d.id, { creator_id: row.creator_id, before: (row.audience as Record<string, unknown> | null) ?? null, after: audience as Record<string, unknown> });
  const { email, name } = await userContact(row.creator_id);
  if (email) info.push(mailInfo(await sendEmail(simpleMail(email, "Estadísticas revisadas", `Hola ${name}, hemos revisado tus estadísticas. Ya puedes ver tu audiencia en el panel, en Estadísticas.${d.admin_note ? ` Nota: ${d.admin_note}` : ""}`, undefined, "stats.reviewed"), { creator_id: row.creator_id }), email));
  revalidatePath("/app/admin/estadisticas");
  revalidatePath(`/app/admin/creadores/${row.creator_id}`);
  return { ok: true, info: info.join(" ") };
}

/* ---------- Cuentas vinculadas ---------- */
/** Vincula, rechaza o retira la vinculación. El creador sale de la cuenta (no del formulario) y siempre se le avisa (#157, #266). */
export async function setLinkStatus(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "platform.manage");
  if (denied) return { error: denied };
  const p = z.object({ account_id: uuid(), status: z.enum(["pending", "linked", "rejected"]), note: z.string().trim().max(300).optional() }).safeParse(Object.fromEntries(formData));
  if (!p.success) return invalid(p.error);
  const admin = createAdminClient();
  const { data: acc, error: readError } = await admin.from("creator_accounts").select("creator_id, handle, platform, link_status").eq("id", p.data.account_id).maybeSingle();
  if (readError) return { error: dbErrorMessage(readError) };
  if (!acc) return { error: "Cuenta no encontrada." };
  // Al rechazar, el motivo queda en la cuenta (link_note): el creador lo ve en Cuentas vinculadas y le llega por email.
  if (p.data.status === "rejected" && !p.data.note) return { error: "Escribe el motivo del rechazo: lo verá el creador.", fieldErrors: { note: "Obligatorio al rechazar." } };
  // «Quitar vinculación» (volver a pendiente) borra también el código y la fecha de la petición, como cuando el
  // creador cancela: si no, la cuenta reaparecería en «Cuentas por verificar» con el código antiguo.
  const unlink = p.data.status === "pending" ? { link_code: null, link_requested_at: null } : {};
  const { error } = await admin
    .from("creator_accounts")
    .update({ link_status: p.data.status, linked_at: p.data.status === "linked" ? new Date().toISOString() : null, link_note: p.data.status === "rejected" ? p.data.note : null, ...unlink })
    .eq("id", p.data.account_id);
  if (error) return { error: dbErrorMessage(error) };
  // Vincular o desvincular a mano cambia las cuentas que cuentan para el precio sugerido (igual que verifyLink).
  try {
    await recomputeCreatorPrice(acc.creator_id);
  } catch (e) {
    reportError("setLinkStatus: recalcular precio", e, { creator: acc.creator_id });
  }
  await audit(s.userId, `account.${p.data.status}`, "creator_account", p.data.account_id, { creator_id: acc.creator_id, platform: acc.platform, handle: acc.handle, before: { link_status: acc.link_status }, after: { link_status: p.data.status }, note: p.data.note || null });
  let info: string | undefined;
  if (acc.link_status !== p.data.status) {
    const { email, name } = await userContact(acc.creator_id);
    const kind = p.data.status === "pending" ? "unlinked" : p.data.status;
    if (email) info = mailInfo(await sendEmail(accountLinkMail(email, name, acc.handle, kind, p.data.note), { creator_id: acc.creator_id }), email);
  }
  revalidatePath(`/app/admin/creadores/${acc.creator_id}`);
  revalidatePath("/app/admin/creadores");
  revalidatePath("/app/admin");
  return { ok: true, info };
}

/* ---------- Búsqueda de creadores (selector con búsqueda, #184) ---------- */
export async function searchCreators(q: string): Promise<{ id: string; name: string; email: string; status: string }[]> {
  await requireRole("admin");
  const term = z.string().trim().max(80).catch("").parse(q);
  const admin = createAdminClient();
  const { data: hits, error } = await admin.rpc("admin_creator_search", { p_q: term, p_status: "all", p_limit: 20, p_offset: 0 });
  if (error) throw new Error(dbErrorMessage(error, "No se pudo buscar."));
  const ids = (hits ?? []).map((h) => h.user_id);
  if (!ids.length) return [];
  const [{ data: cs }, { data: users }] = await Promise.all([admin.from("creators").select("user_id, display_name, review_status").in("user_id", ids), admin.rpc("auth_users_by_ids", { p_ids: ids })]);
  const emails = new Map((users ?? []).map((u) => [u.id, u.email ?? ""]));
  return (cs ?? [])
    .map((c) => ({ id: c.user_id, name: c.display_name || "(sin nombre)", email: emails.get(c.user_id) ?? "", status: c.review_status as string }))
    .sort((a, b) => a.name.localeCompare(b.name, "es"));
}
