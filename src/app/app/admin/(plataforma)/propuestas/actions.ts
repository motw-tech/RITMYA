"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { permissionError } from "@/lib/admin-permissions";
import { getCommissions, getServicePrices } from "@/lib/config";
import { audit } from "@/lib/audit";
import { dbErrorMessage, reportError } from "@/lib/db";
import { mailInfo, proposalMail, sendEmail } from "@/lib/email";
import { siteUrl } from "@/lib/env";
import { formatDateEs } from "@/lib/dates";
import { proposalTotalText, computeProposal, draftDiscount, draftLines, keepSavedServicePrice, prizeCapFromConfig, proposalSlug, proposalToken, PROPOSAL_SERVICE_KEYS, readLines, todayMadrid, type ProposalDraft } from "@/lib/proposals";
import { invalid, uuid, z } from "@/lib/validation";
import type { ActionState } from "@/lib/action-state";

const LABELS = { recipient_name: "Nombre", recipient_company: "Empresa", recipient_email: "Email", budget_eur: "Presupuesto", valid_until: "Válida hasta", notes: "Notas" };

const discount = z
  .object({ kind: z.enum(["pct", "eur"]), value: z.number("El descuento tiene que ser un número.").min(0, "El descuento no puede ser negativo.").max(10_000_000, "Descuento demasiado alto.") })
  .refine((d) => d.kind !== "pct" || d.value <= 100, "Un descuento en % va de 0 a 100.")
  .nullable();

const schema = z.object({
  recipient_name: z.string().trim().min(1, "Escribe a quién va la propuesta.").max(120),
  recipient_company: z.string().trim().max(120),
  recipient_email: z.union([z.literal(""), z.string().trim().email("Email no válido.").max(254)]),
  budget_eur: z.number("Escribe el presupuesto en euros.").min(0, "No puede ser negativo.").max(10_000_000, "Presupuesto demasiado alto.").nullable(),
  budget_discount: discount,
  service: z.enum(["none", ...PROPOSAL_SERVICE_KEYS]),
  service_discount: discount,
  extras: z
    .array(z.object({ label: z.string().trim().max(160), unit_eur: z.number("Precio no válido.").min(0).max(10_000_000), qty: z.number().int("La cantidad es un número entero.").min(1).max(1000), discount }))
    .max(20, "Como mucho 20 conceptos."),
  discount,
  notes: z.string().trim().max(4000),
  valid_until: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Elige una fecha."),
});

export type ProposalInput = z.input<typeof schema>;

async function guard() {
  const s = await requireRole("admin");
  return { s, denied: permissionError(s.profile, "platform.manage") };
}

/** Crea (sin `id`) o guarda una propuesta. El total se calcula aquí otra vez con los precios vigentes. */
export async function saveProposal(input: ProposalInput, id?: string): Promise<ActionState> {
  const { s, denied } = await guard();
  if (denied) return { error: denied };
  if (id && !uuid().safeParse(id).success) return { error: "Propuesta no válida." };
  const p = schema.safeParse(input);
  if (!p.success) return invalid(p.error, LABELS);
  const d = p.data;
  if (!id && d.valid_until < todayMadrid()) return { error: "La fecha de validez ya ha pasado.", fieldErrors: { valid_until: "Elige una fecha a partir de hoy." } };

  let prices, commissions;
  try {
    [prices, commissions] = await Promise.all([getServicePrices(), getCommissions()]);
  } catch (e) {
    return { error: `No se pudieron leer los precios (${e instanceof Error ? e.message : "error"}). Inténtalo de nuevo.` };
  }
  const draft: ProposalDraft = { budget_eur: d.budget_eur, budget_discount: d.budget_discount, service: d.service, service_discount: d.service_discount, extras: d.extras, discount: d.discount };
  let lines = draftLines(draft, prices);
  if (!lines.length) return { error: "Añade al menos el presupuesto, un servicio o un concepto." };
  const general = draftDiscount(d.discount);
  const admin = createAdminClient();

  // Premios y servicio: los de la propuesta si ya existía (no cambian al editarla), los de Parámetros si es nueva.
  let prizePct = Number(commissions.prize_pool_pct) || 0;
  let servicePct = Number(commissions.artist_pct) || 0;
  let before: Record<string, unknown> | null = null;
  if (id) {
    const { data, error } = await admin.from("proposals").select("*").eq("id", id).maybeSingle();
    if (error) return { error: dbErrorMessage(error) };
    if (!data) return { error: "Esta propuesta ya no existe." };
    before = data;
    // Aceptada: es lo que firmó el cliente; no se cambia (auditoría 15/11/2026).
    if (data.status === "accepted") return { error: "Esta propuesta ya está aceptada: no se puede cambiar. Si hace falta otra, crea una nueva." };
    // Enviada: el cliente la acepta escribiendo su email; sin email no podría.
    if (data.status === "sent" && !d.recipient_email) return { error: "Está enviada: el email del destinatario es obligatorio para que pueda aceptarla.", fieldErrors: { recipient_email: "Obligatorio en una propuesta enviada." } };
    prizePct = Number(data.prize_pct);
    servicePct = Number(data.service_pct);
    lines = keepSavedServicePrice(lines, readLines(data.lines));
  }
  const totals = computeProposal(lines, general, prizePct, prizeCapFromConfig(commissions.prize_pool_max_eur));
  const row = {
    recipient_name: d.recipient_name,
    recipient_company: d.recipient_company || null,
    recipient_email: d.recipient_email || null,
    lines: lines as unknown as import("@/lib/database.types").Json,
    discount_kind: general?.kind ?? null,
    discount_value: general?.value ?? null,
    total_cents: totals.total_cents,
    prize_pct: prizePct,
    service_pct: servicePct,
    notes: d.notes || null,
    valid_until: d.valid_until,
  };

  if (id) {
    // Con la condición en la escritura: si el cliente la acepta mientras se guarda, no se cambia lo que ha firmado.
    const { data: saved, error } = await admin.from("proposals").update(row).eq("id", id).neq("status", "accepted").select("id");
    if (error) return { error: dbErrorMessage(error) };
    if (!saved?.length) return { error: "El cliente acaba de aceptar esta propuesta (o ya no existe): no se ha cambiado. Si hace falta otra, crea una nueva." };
    await audit(s.userId, "proposal.update", "proposal", id, { before: before ?? undefined, after: row });
    revalidatePath("/app/admin/propuestas");
    return { ok: true, id };
  }
  // Enlace con el nombre («/propuesta/sello-demo»; si ya existe, «sello-demo-2»). No cambia al editar: puede estar
  // ya enviado. Si otra propuesta coge el mismo a la vez (23505), se vuelve a mirar cuál queda libre.
  const base = proposalSlug(d.recipient_company || d.recipient_name);
  let data: { id: string } | null = null;
  let error: Parameters<typeof dbErrorMessage>[0] = null;
  for (let attempt = 0; attempt < 5 && !data; attempt++) {
    const r = await admin.from("proposals").insert({ ...row, token: proposalToken(base), created_by: s.userId }).select("id").single();
    data = r.data;
    error = r.error;
    if (error && error.code !== "23505") break;
  }
  if (error || !data) return { error: dbErrorMessage(error) };
  await audit(s.userId, "proposal.create", "proposal", data.id, { recipient: d.recipient_company || d.recipient_name, total_cents: totals.total_cents });
  revalidatePath("/app/admin/propuestas");
  redirect(`/app/admin/propuestas/${data.id}?creada=1`);
}

/** Envía la propuesta por email con el enlace y la marca como enviada. */
export async function sendProposal(id: string, message: string): Promise<ActionState> {
  const { s, denied } = await guard();
  if (denied) return { error: denied };
  if (!uuid().safeParse(id).success) return { error: "Propuesta no válida." };
  if (message.length > 2000) return { error: "El mensaje es demasiado largo (2.000 caracteres como mucho)." };
  const admin = createAdminClient();
  const { data: p, error } = await admin.from("proposals").select("*").eq("id", id).maybeSingle();
  if (error) return { error: dbErrorMessage(error) };
  if (!p) return { error: "Esta propuesta ya no existe." };
  if (!p.recipient_email) return { error: "Falta el email del destinatario: añádelo y guarda antes de enviar." };
  if (p.valid_until < todayMadrid()) return { error: "La propuesta ha caducado: cambia la fecha de validez antes de enviarla." };

  const href = `${siteUrl()}/propuesta/${p.token}`;
  const r = await sendEmail(
    proposalMail(p.recipient_email, { name: p.recipient_name, company: p.recipient_company, total: proposalTotalText(Number(p.total_cents)), validUntil: formatDateEs(`${p.valid_until}T12:00:00Z`), href, message }, s.email ?? undefined),
    { proposal_id: p.id },
  );
  if (!r.ok && !r.skipped) return { error: `No se pudo enviar el correo: ${r.error ?? "error desconocido"}.` };
  const now = new Date().toISOString();
  const { error: uErr } = await admin.from("proposals").update(p.status === "accepted" ? { sent_at: now } : { status: "sent", sent_at: now }).eq("id", id);
  if (uErr) reportError("proposal: marcar enviada", uErr);
  await audit(s.userId, "proposal.sent", "proposal", id, { to: p.recipient_email });
  revalidatePath("/app/admin/propuestas", "layout");
  return { ok: true, info: mailInfo(r, p.recipient_email) };
}

/** Cambia el estado a mano (p. ej. enviada por WhatsApp o aceptada por teléfono). */
export async function setProposalStatus(id: string, status: "draft" | "sent" | "accepted"): Promise<ActionState> {
  const { s, denied } = await guard();
  if (denied) return { error: denied };
  if (!uuid().safeParse(id).success || !["draft", "sent", "accepted"].includes(status)) return { error: "Datos no válidos." };
  const admin = createAdminClient();
  // Aceptada: lo que firmó el cliente no vuelve a borrador ni a enviada (auditoría 15/11/2026).
  const { data: was } = await admin.from("proposals").select("status").eq("id", id).maybeSingle();
  if (was?.status === "accepted" && status !== "accepted") return { error: "Esta propuesta ya está aceptada: no se puede cambiar de estado. Si hace falta otra, crea una nueva." };
  // Enviada = el cliente puede aceptarla desde el enlace escribiendo su email (auditoría 14/11/2026): sin email no hay
  // con qué comprobarlo.
  if (status === "sent") {
    const { data: cur } = await admin.from("proposals").select("recipient_email, valid_until").eq("id", id).maybeSingle();
    if (cur && !cur.recipient_email) return { error: "Falta el email del destinatario: añádelo y guarda antes de marcarla como enviada." };
    // Caducada: el cliente solo vería «caducó». Primero se cambia la fecha de validez.
    if (cur && cur.valid_until < todayMadrid()) return { error: "Ha caducado: cambia la fecha de validez y guarda antes de marcarla como enviada." };
  }
  const now = new Date().toISOString();
  const patch = status === "accepted" ? { status, accepted_at: now } : status === "sent" ? { status, sent_at: now, accepted_at: null } : { status, accepted_at: null };
  let q = admin.from("proposals").update(patch).eq("id", id);
  // Lo aceptado no vuelve atrás aunque el cliente acepte justo ahora.
  if (status !== "accepted") q = q.neq("status", "accepted");
  const { data, error } = await q.select("id").maybeSingle();
  if (error) return { error: dbErrorMessage(error) };
  if (!data) return { error: status !== "accepted" ? "Esta propuesta ya no existe o el cliente acaba de aceptarla." : "Esta propuesta ya no existe." };
  await audit(s.userId, "proposal.status", "proposal", id, { status });
  revalidatePath("/app/admin/propuestas", "layout");
  return { ok: true };
}

export async function deleteProposal(id: string): Promise<ActionState> {
  const { s, denied } = await guard();
  if (denied) return { error: denied };
  if (!uuid().safeParse(id).success) return { error: "Propuesta no válida." };
  const admin = createAdminClient();
  const { data, error } = await admin.from("proposals").delete().eq("id", id).select("recipient_name, recipient_company, total_cents").maybeSingle();
  if (error) return { error: dbErrorMessage(error) };
  if (data) await audit(s.userId, "proposal.delete", "proposal", id, { recipient: data.recipient_company || data.recipient_name, total_cents: data.total_cents });
  revalidatePath("/app/admin/propuestas");
  redirect("/app/admin/propuestas");
}


/**
 * Enlace nuevo para una propuesta (auditoría 14/11/2026): el anterior deja de funcionar. Para las propuestas creadas con
 * el enlace solo con el nombre, que se podía adivinar. Hay que volver a enviarlo.
 */
export async function regenerateProposalLink(id: string): Promise<ActionState> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "platform.manage");
  if (denied) return { error: denied };
  const admin = createAdminClient();
  const { data: p } = await admin.from("proposals").select("id, token, recipient_company, recipient_name, status").eq("id", id).maybeSingle();
  if (!p) return { error: "Propuesta no encontrada." };
  if (p.status === "accepted") return { error: "Ya está aceptada: no hace falta otro enlace." };
  const token = proposalToken(proposalSlug(p.recipient_company || p.recipient_name));
  const { error } = await admin.from("proposals").update({ token, previous_token: null }).eq("id", id);
  if (error) return { error: dbErrorMessage(error) };
  await audit(s.userId, "proposal.link_regenerated", "proposal", id, { from: p.token, to: token });
  revalidatePath(`/app/admin/propuestas/${id}`);
  return { ok: true, info: "Enlace nuevo creado: el anterior ya no funciona. Envíalo otra vez." };
}
