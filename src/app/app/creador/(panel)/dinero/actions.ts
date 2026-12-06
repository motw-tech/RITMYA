"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { reauthenticate } from "@/lib/reauth";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCommissions, getPanelContent } from "@/lib/config";
import { adminRecipients, contactNotificationMail, sendEmail, simpleMail } from "@/lib/email";
import { siteUrl } from "@/lib/env";
import { formatMoney } from "@/lib/pricing";
import { logActivity, toJson } from "@/lib/db";
import { ibanFixable, maskIban } from "@/lib/creator/fiscal";
import { fiscalKindOf } from "@/lib/creator/validation";
import { getCampaignFlow } from "@/lib/campaign-settings";
import { hitLimit } from "@/lib/rate-limit";
import { payoutHeldText } from "@/lib/publication";

/** IBAN (o, en datos antiguos, email de PayPal) enmascarado para avisos y registros. */
const maskDest = (v: string) => (v.includes("@") ? `PayPal ${v.replace(/^(.).*(@.*)$/, "$1***$2")}` : maskIban(v));
import { allIssues, fiscalSchema, type FiscalInput } from "@/lib/creator/validation";
import { creatorCannot, notifyLater, removeUpload, toUserError, verifyUpload } from "@/lib/creator/server";
import { fail, failAll, ok, type ActionResult } from "@/lib/creator/result";

/**
 * Datos de cobro (#99, #233). El IBAN decide a dónde va el dinero: cambiarlo exige reautenticación, no se puede
 * con un cobro en curso (se paga al IBAN con el que se pidió), se avisa por email y queda en el registro enmascarado.
 */
export async function saveFiscal(input: FiscalInput & { password?: string }): Promise<ActionResult> {
  const s = await requireRole("creator");
  const p = fiscalSchema.safeParse(input);
  // Todos los errores a la vez (C12 de la auditoría de Joan).
  if (!p.success) return failAll(allIssues(p.error));
  const admin = createAdminClient();
  const { data: row, error: e0 } = await admin.from("creators").select("fiscal").eq("user_id", s.userId).maybeSingle();
  if (e0 || !row) return fail(toUserError(e0, "saveFiscal: leer"));
  const before = (row.fiscal ?? null) as { iban?: string; paypal_email?: string; revolut_tag?: string; kind?: string; is_company?: boolean; vat_registered?: boolean } | null;
  const kind = fiscalKindOf(p.data);
  // A dónde va el dinero: el IBAN (17/11/2026, PayPal próximamente). Un particular que solo tenía PayPal y pone su IBAN
  // también lo cambia: mismas garantías (contraseña y aviso por email).
  const destBefore = before ? before.iban || before.paypal_email || "" : "";
  const destAfter = p.data.iban;
  const ibanChanged = !!destBefore && destBefore !== destAfter;
  // El usuario de Revolut también es a dónde se paga (de Revolut a Revolut): poner uno nuevo o cambiarlo pide lo mismo
  // que el IBAN (auditoría 25/11/2026). No bloquea un cobro abierto: el cobro guarda el usuario con el que se pidió.
  const tagChanged = !!destBefore && !!p.data.revolut_tag && p.data.revolut_tag !== (before?.revolut_tag ?? "");
  if (ibanChanged) {
    // Con un cobro en curso no se cambia, salvo que la transferencia se devolviera (IBAN mal o cerrado) y no esté ya
    // en una remesa ni en una transferencia de Adyen: se le vuelve a pagar al IBAN corregido.
    const { data: open, error: e1 } = await admin.from("payouts").select("returned_at, batch_id, transfer_provider_ref, transfer_claimed_at").eq("creator_id", s.userId).in("status", ["requested", "invoice_received"]);
    if (e1) return fail(toUserError(e1, "saveFiscal: cobros"));
    if ((open ?? []).some((x) => !ibanFixable(x))) return fail("Tienes un cobro en curso: lo pagamos al IBAN con el que lo pediste. Podrás cambiarlo cuando esté pagado (o escríbenos desde Ayuda si es urgente).", "iban");
  }
  if (ibanChanged || tagChanged) {
    const reauth = await reauthenticate(s, typeof input.password === "string" ? input.password.slice(0, 200) : undefined);
    if (reauth) return fail(reauth, "password");
  }
  const { error } = await admin.from("creators").update({ fiscal: toJson({ ...p.data, kind, is_company: kind === "empresa", vat_registered: kind === "particular" ? false : (p.data.vat_registered ?? true), iban: p.data.iban, paypal_email: undefined }) }).eq("user_id", s.userId);
  if (error) return fail(toUserError(error, "saveFiscal"));
  await logActivity(s.userId, ibanChanged ? "creator.iban_changed" : tagChanged ? "creator.revtag_changed" : "creator.fiscal", "creator", s.userId, ibanChanged ? { from: maskDest(destBefore), to: maskDest(destAfter) } : tagChanged ? { from: before?.revolut_tag ?? null, to: p.data.revolut_tag } : undefined);
  if (ibanChanged || tagChanged) {
    const what = ibanChanged ? `de ${maskDest(destBefore)} a ${maskDest(destAfter)}` : `tu usuario de Revolut ahora es @${p.data.revolut_tag}`;
    notifyLater("saveFiscal: aviso de cambio de destino", () =>
      sendEmail(simpleMail(s.email, "Tus datos de cobro han cambiado", `Hemos cambiado a dónde te pagamos: ${what}. Si no has sido tú, escríbenos cuanto antes respondiendo a este correo o desde Ayuda.`, { label: "Revisar mis datos", href: `${siteUrl()}/app/creador/dinero` })),
    );
  }
  revalidatePath("/app/creador/dinero");
  revalidatePath("/app/creador");
  return ok();
}

/**
 * Pide un cobro (reunión del 06/11/2026): sin comisión, lo que ya lleva payout_wait_days (30) disponible; con `early`,
 * todo lo disponible y se descuenta early_payout_pct (7,5 %) solo de lo que aún no los ha cumplido, desde
 * early_payout_min_eur (100 €). A un IBAN que no es de Revolut se descuenta además bank_transfer_fee_eur (2,5 €) en
 * cada cobro (17/11/2026). Importe, reserva de movimientos y «un solo cobro abierto», en una transacción.
 */
/** Relecturas de publicaciones al pedir el cobro (Apify, de pago) por creador y día. */
const PAYOUT_RECHECKS_PER_DAY = { max: 5, window: 24 * 60 * 60 };
const PAYOUT_RECHECK_LIMITED = "Has intentado pedir el cobro demasiadas veces hoy. Inténtalo mañana o escríbenos.";

export async function requestPayout(input?: { early?: boolean }): Promise<ActionResult<{ info?: string }>> {
  const s = await requireRole("creator");
  const blocked = await creatorCannot(s.userId, "payout");
  if (blocked) return fail(blocked);
  const [panel, com, flow] = await Promise.all([getPanelContent(), getCommissions(), getCampaignFlow()]);
  const early = input?.early === true;
  // Antes de cobrar, los vídeos que se cobran se vuelven a leer (AD3, 06/12/2026): lo de un vídeo borrado o archivado
  // se queda fuera (lo decide creator_request_payout con lo que se acaba de apuntar).
  if (flow.payout_check_publications) {
    // Cada relectura es una ejecución de pago de Apify: como mucho unas pocas al día por creador (auditoría post-Joan),
    // igual que las demás lecturas que puede lanzar él.
    if (!(await hitLimit(`payoutRecheck:user:${s.userId}`, PAYOUT_RECHECKS_PER_DAY))) return fail(PAYOUT_RECHECK_LIMITED);
    const { recheckPublicationsBeforePayout } = await import("@/lib/views");
    await recheckPublicationsBeforePayout(s.userId);
  }
  const { data, error } = await createAdminClient().rpc("creator_request_payout", {
    p_creator: s.userId,
    p_early_pct: com.early_payout_pct,
    p_min_cents: Math.round(panel.payout_min_eur * 100),
    p_wait_days: com.payout_wait_days,
    p_early: early,
    p_early_min_cents: Math.round(com.early_payout_min_eur * 100),
    p_bank_fee_cents: Math.round(com.bank_transfer_fee_eur * 100),
  });
  if (error) return fail(error.code === "23505" ? "Ya tienes un cobro en curso. Espera a que se pague." : toUserError(error, "requestPayout", "No se pudo crear el cobro. Inténtalo de nuevo."));
  const r = data as { payout_id: string; amount_cents: number; fee_cents: number; net_cents: number; early_cents?: number; early_fee_cents?: number; bank_fee_cents?: number; held_campaigns?: string[] | null };
  const admins = await adminRecipients();
  if (admins.length) {
    const fees = [
      r.early_fee_cents ? `${formatMoney(r.early_fee_cents)} (${com.early_payout_pct} % de los ${formatMoney(r.early_cents ?? 0)} con menos de ${com.payout_wait_days} días)` : "",
      r.bank_fee_cents ? `${formatMoney(r.bank_fee_cents)} de transferencia (no es Revolut)` : "",
    ].filter(Boolean);
    notifyLater("requestPayout", () =>
      sendEmail(contactNotificationMail(admins, { name: s.profile.full_name ?? s.email, email: s.email, kind: "cobro", message: `Ha solicitado un cobro${early ? " anticipado" : ""}: ${formatMoney(r.amount_cents)}${fees.length ? ` − ${fees.join(" − ")}` : ""} = ${formatMoney(r.net_cents)} a pagar. Revisa Admin → Cobros.` }, "/app/admin/dinero")),
    );
  }
  revalidatePath("/app/creador/dinero");
  revalidatePath("/app/creador");
  // Campañas que se han quedado fuera por un vídeo borrado o archivado: el cobro sale sin ellas y se le dice por qué.
  const held = r.held_campaigns ?? [];
  return ok(held.length ? { info: `Cobro pedido sin lo que no se puede cobrar. ${payoutHeldText(held)}` } : {});
}

/** Adjunta o sustituye la factura de un cobro abierto (#38). Un cobro pagado o rechazado no se reabre. */
export async function attachInvoice(input: { payout_id: string; path: string; invoice_number?: string }): Promise<ActionResult> {
  const s = await requireRole("creator");
  const p = z.object({ payout_id: z.uuid(), path: z.string().min(5).max(300), invoice_number: z.string().trim().max(60, "El número de factura admite 60 caracteres.").optional() }).safeParse(input);
  if (!p.success) {
    await removeUpload("invoice", s.userId, input.path);
    return fail(p.error.issues[0]?.message ?? "Datos no válidos.");
  }
  const bad = await verifyUpload("invoice", s.userId, p.data.path);
  if (bad) return fail(bad);
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("attach_payout_invoice", { p_payout: p.data.payout_id, p_creator: s.userId, p_path: p.data.path, p_number: p.data.invoice_number || null });
  if (error) {
    await removeUpload("invoice", s.userId, p.data.path);
    return fail(toUserError(error, "attachInvoice"));
  }
  // La factura sustituida se borra si ya no justifica ningún cobro (la sustitución queda en activity_log). Si la usa
  // otro cobro, se queda (auditoría 25/11/2026).
  const previous = (data as { previous_path: string | null }).previous_path;
  if (previous) await removeUpload("invoice", s.userId, previous);
  revalidatePath("/app/creador/dinero");
  return ok();
}
