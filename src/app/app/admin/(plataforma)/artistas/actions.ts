"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { accessLinkFor, createUserAsAdmin, ensureProfile } from "@/lib/admin-users";
import { sendEmail, simpleMail } from "@/lib/email";
import { formatMoney } from "@/lib/pricing";
import { siteUrl } from "@/lib/env";
import { checked, dbErrorMessage, logActivity } from "@/lib/db";

export interface OrgState {
  ok?: boolean;
  error?: string;
  info?: string;
  link?: string;
  name?: string;
  email?: string;
}

const log = logActivity;

/** La nota interna vive en organization_private (solo admin), no en la fila que leen los miembros (#72). */
async function saveInternalNote(orgId: string, note: string | undefined) {
  const admin = createAdminClient();
  checked("org: nota interna", await admin.from("organization_private").upsert({ org_id: orgId, internal_note: note || null }, { onConflict: "org_id" }));
}

const url = z.string().trim().url().max(300).or(z.literal("")).optional();
const orgSchema = z.object({
  name: z.string().trim().min(2, "El nombre es obligatorio").max(120),
  type: z.enum(["artist", "label", "distributor", "manager", "brand"]).default("artist"),
  spotify_url: url,
  instagram_url: url,
  tiktok_url: url,
  website: url,
  contact_email: z.string().trim().email().or(z.literal("")).optional(),
  contact_phone: z.string().trim().max(40).optional(),
  fiscal_name: z.string().trim().max(200).optional(),
  fiscal_id: z.string().trim().max(40).optional(),
  fiscal_address: z.string().trim().max(300).optional(),
  internal_note: z.string().trim().max(2000).optional(),
  service_pct: z.coerce.number().min(0).max(90).default(20),
});

const clean = (d: z.infer<typeof orgSchema>) => ({
  name: d.name,
  type: d.type,
  spotify_url: d.spotify_url || null,
  instagram_url: d.instagram_url || null,
  tiktok_url: d.tiktok_url || null,
  website: d.website || null,
  contact_email: d.contact_email || null,
  contact_phone: d.contact_phone || null,
  fiscal_name: d.fiscal_name || null,
  fiscal_id: d.fiscal_id || null,
  fiscal_address: d.fiscal_address || null,
  service_pct: d.service_pct,
});

/** Alta de organización; opcionalmente invita a la primera persona del equipo y devuelve su enlace. */
export async function createOrganization(_prev: OrgState, formData: FormData): Promise<OrgState> {
  const s = await requireRole("admin");
  const raw = Object.fromEntries(formData);
  const p = orgSchema.safeParse(raw);
  if (!p.success) return { error: p.error.issues[0]?.message ?? "Revisa los campos (los enlaces con https://)." };
  const first = z.object({ member_name: z.string().trim().max(120).optional(), member_email: z.string().trim().email().or(z.literal("")).optional() }).safeParse(raw);
  const admin = createAdminClient();
  const { data: org, error } = await admin.from("organizations").insert({ ...clean(p.data), created_by: s.userId }).select("id").single();
  if (error || !org) return { error: dbErrorMessage(error, "No se pudo crear") };
  if (p.data.internal_note) await saveInternalNote(org.id, p.data.internal_note);
  await log(s.userId, "org.create", "organization", org.id, { type: p.data.type });

  if (first.success && first.data.member_email) {
    const r = await inviteMemberInternal(s.userId, org.id, first.data.member_email, first.data.member_name || p.data.name, "owner", false);
    if (r.error) return { error: `Organización creada, pero la invitación falló: ${r.error}` };
    return { ok: true, link: r.link, name: first.data.member_name || p.data.name, email: first.data.member_email, info: org.id };
  }
  redirect(`/app/admin/artistas/${org.id}`);
}

export async function updateOrganization(_prev: OrgState, formData: FormData): Promise<OrgState> {
  const s = await requireRole("admin");
  const raw = Object.fromEntries(formData);
  const id = z.string().uuid().safeParse(raw.id);
  const p = orgSchema.safeParse(raw);
  if (!id.success || !p.success) return { error: p.success ? "Id no válido" : p.error.issues[0]?.message ?? "Revisa los campos" };
  const admin = createAdminClient();
  const { data: before } = await admin.from("organizations").select("service_pct").eq("id", id.data).maybeSingle();
  const { error } = await admin.from("organizations").update(clean(p.data)).eq("id", id.data);
  if (error) return { error: dbErrorMessage(error) };
  await saveInternalNote(id.data, p.data.internal_note);
  await log(s.userId, "org.update", "organization", id.data, before && Number(before.service_pct) !== p.data.service_pct ? { service_pct: { from: Number(before.service_pct), to: p.data.service_pct } } : undefined);
  revalidatePath(`/app/admin/artistas/${id.data}`);
  revalidatePath("/app/artista", "layout");
  return { ok: true };
}

/**
 * Borra una organización solo si no tiene actividad económica ni campañas (#19). Con movimientos, facturas o
 * campañas hay que conservarla: se pausa en su lugar (los datos contables se guardan años).
 */
export async function deleteOrganization(id: string): Promise<OrgState> {
  const s = await requireRole("admin");
  const admin = createAdminClient();
  const [{ count: txs }, { count: invoices }, { count: campaigns }] = await Promise.all([
    admin.from("org_transactions").select("id", { count: "exact", head: true }).eq("org_id", id),
    admin.from("org_invoices").select("id", { count: "exact", head: true }).eq("org_id", id),
    admin.from("campaigns").select("id", { count: "exact", head: true }).eq("org_id", id),
  ]);
  if ((txs ?? 0) + (invoices ?? 0) + (campaigns ?? 0) > 0) {
    return { error: "No se puede borrar: tiene campañas, movimientos o facturas, que hay que conservar por obligación contable. Si ya no trabaja con vosotros, quita a su equipo y cancela sus campañas." };
  }
  const { error } = await admin.from("organizations").delete().eq("id", id);
  if (error) return { error: dbErrorMessage(error) };
  await log(s.userId, "org.delete", "organization", id);
  redirect("/app/admin/artistas");
}

/* ---------- Equipo ---------- */
async function inviteMemberInternal(actorId: string, orgId: string, emailRaw: string, fullName: string, role: "owner" | "member", sendMail: boolean): Promise<{ link?: string; error?: string; mailed?: boolean }> {
  const admin = createAdminClient();
  const email = emailRaw.trim().toLowerCase();
  let userId: string;
  try {
    // Una cuenta existente nunca cambia de rol: un creador o un admin no se convierten en artista.
    const r = await createUserAsAdmin({ email, fullName, role: "artist", invite: false });
    if (r.existed && r.role === "creator") return { error: "Ese email ya tiene una cuenta de creador. Usa otro email para el equipo." };
    if (r.existed && r.role === "admin") return { error: "Ese email es de un administrador. Usa otro email para el equipo." };
    userId = r.userId;
    const finalRole = await ensureProfile(userId, "artist", fullName, { created: !r.existed });
    if (finalRole !== "artist") return { error: "Ese email ya tiene una cuenta que no es de artista. Usa otro email para el equipo." };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudo crear el usuario" };
  }

  const { error } = await admin.from("organization_members").upsert({ org_id: orgId, user_id: userId, email, full_name: fullName, role, status: "active", invited_by: actorId, joined_at: new Date().toISOString() }, { onConflict: "org_id,email" });
  if (error) return { error: error.message };
  await log(actorId, "org.invite", "organization", orgId, { email, role });

  let link: string;
  try {
    link = await accessLinkFor(email, "/app/artista", actorId);
  } catch (e) {
    return { error: `Miembro añadido, pero no se pudo generar el enlace: ${e instanceof Error ? e.message : "error"}` };
  }
  let mailed = false;
  if (sendMail) {
    const { data: org } = await admin.from("organizations").select("name").eq("id", orgId).maybeSingle();
    const r = await sendEmail(simpleMail(email, `Tu acceso a Viralizamos (${org?.name ?? "tu organización"})`, `Hola ${fullName}, te hemos dado acceso al panel de ${org?.name ?? "tu organización"} en Viralizamos. Desde ahí verás las campañas, podrás aprobarlas y seguir los vídeos de los creadores. Entra con el botón de abajo (enlace de un solo uso, caduca en 1 hora).`, { label: "Entrar en mi panel", href: link }));
    mailed = r.ok;
  }
  return { link, mailed };
}

export async function inviteMember(_prev: OrgState, formData: FormData): Promise<OrgState> {
  const s = await requireRole("admin");
  const p = z.object({ org_id: z.string().uuid(), full_name: z.string().trim().min(2, "Nombre de la persona").max(120), email: z.string().trim().email("Email no válido"), role: z.enum(["owner", "member"]).default("member"), send_mail: z.string().optional() }).safeParse(Object.fromEntries(formData));
  if (!p.success) return { error: p.error.issues[0]?.message ?? "Revisa los campos" };
  const r = await inviteMemberInternal(s.userId, p.data.org_id, p.data.email, p.data.full_name, p.data.role, !!p.data.send_mail);
  if (r.error) return { error: r.error };
  revalidatePath(`/app/admin/artistas/${p.data.org_id}`);
  return { ok: true, link: r.link, name: p.data.full_name, email: p.data.email, info: r.mailed ? "Correo enviado." : undefined };
}

export async function memberAccessLink(memberId: string): Promise<{ ok: boolean; link?: string; error?: string }> {
  const s = await requireRole("admin");
  if (!z.string().uuid().safeParse(memberId).success) return { ok: false, error: "No encontrado" };
  const admin = createAdminClient();
  const { data: m } = await admin.from("organization_members").select("email").eq("id", memberId).neq("status", "removed").maybeSingle();
  if (!m) return { ok: false, error: "No encontrado" };
  try {
    return { ok: true, link: await accessLinkFor(m.email, "/app/artista", s.userId) };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "No se pudo generar el enlace" };
  }
}

export async function removeMember(_prev: OrgState, formData: FormData): Promise<OrgState> {
  const s = await requireRole("admin");
  const p = z.object({ member_id: z.string().uuid(), org_id: z.string().uuid() }).safeParse(Object.fromEntries(formData));
  if (!p.success) return { error: "Datos no válidos" };
  const admin = createAdminClient();
  const { error } = await admin.from("organization_members").update({ status: "removed" }).eq("id", p.data.member_id);
  if (error) return { error: error.message };
  await log(s.userId, "org.member_removed", "organization", p.data.org_id, { member_id: p.data.member_id });
  revalidatePath(`/app/admin/artistas/${p.data.org_id}`);
  return { ok: true };
}

/* ---------- Saldo de la organización ---------- */
/**
 * Ingreso (con su % de servicio), devolución o ajuste: una función transaccional (org_transaction). El signo se
 * valida, no se corrige en silencio; `request_id` (un uuid por formulario) evita que un doble envío lo duplique.
 */
export async function addOrgTransaction(_prev: OrgState, formData: FormData): Promise<OrgState> {
  const s = await requireRole("admin");
  const p = z
    .object({
      org_id: z.string().uuid(),
      kind: z.enum(["deposit", "adjustment", "refund"]),
      amount_eur: z.coerce.number().min(-1_000_000).max(1_000_000),
      reason: z.string().trim().min(3, "Escribe el motivo: lo verá la organización").max(300),
      service_pct: z.preprocess((v) => (v === "" || v == null ? undefined : v), z.coerce.number().min(0).max(90).optional()),
      request_id: z.string().uuid().optional(),
    })
    .safeParse(Object.fromEntries(formData));
  if (!p.success) return { error: p.error.issues[0]?.message ?? "Revisa los campos" };
  const d = p.data;
  const cents = Math.round(d.amount_eur * 100);
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("org_transaction", { p_org: d.org_id, p_kind: d.kind, p_cents: cents, p_reason: d.reason, p_service_pct: d.kind === "deposit" ? d.service_pct ?? null : null, p_actor: s.userId, p_request_id: d.request_id ?? null });
  if (error) return { error: dbErrorMessage(error) };
  const r = data as { duplicate: boolean; fee_cents: number; service_pct: number | null; balance_cents: number };
  revalidatePath(`/app/admin/artistas/${d.org_id}`);
  revalidatePath("/app/artista", "layout");
  if (r.duplicate) return { ok: true, info: "Ese movimiento ya estaba registrado (doble envío): no se ha duplicado." };
  return { ok: true, info: `Guardado.${r.fee_cents ? ` Servicio ${r.service_pct} %: ${formatMoney(r.fee_cents)}.` : ""} Saldo: ${formatMoney(r.balance_cents)}.` };
}

/** Anula un ingreso, devolución o ajuste con un contra-asiento (también su comisión). No se borra nada. */
export async function reverseOrgTransaction(_prev: OrgState, formData: FormData): Promise<OrgState> {
  const s = await requireRole("admin");
  const p = z.object({ id: z.string().uuid(), org_id: z.string().uuid(), reason: z.string().trim().min(3, "Escribe el motivo de la anulación").max(300) }).safeParse(Object.fromEntries(formData));
  if (!p.success) return { error: p.error.issues[0]?.message ?? "Datos no válidos" };
  const admin = createAdminClient();
  const { data: tx } = await admin.from("org_transactions").select("org_id").eq("id", p.data.id).maybeSingle();
  if (!tx || tx.org_id !== p.data.org_id) return { error: "Movimiento no encontrado." };
  const { data, error } = await admin.rpc("reverse_org_transaction", { p_tx: p.data.id, p_actor: s.userId, p_reason: p.data.reason });
  if (error) return { error: dbErrorMessage(error) };
  const r = data as { delta_cents: number; balance_cents: number };
  revalidatePath(`/app/admin/artistas/${p.data.org_id}`);
  revalidatePath("/app/artista", "layout");
  return { ok: true, info: `Anulado (${r.delta_cents > 0 ? "+" : ""}${formatMoney(r.delta_cents)}). Saldo: ${formatMoney(r.balance_cents)}.` };
}

/* ---------- Facturas a la organización ---------- */
/**
 * Registra una factura emitida. El número es único en toda la plataforma (numeración correlativa, RD 1619/2012).
 * Si ya está pagada, se puede enlazar con el ingreso que la cubre.
 */
export async function registerOrgInvoice(_prev: OrgState, formData: FormData): Promise<OrgState> {
  const s = await requireRole("admin");
  const p = z
    .object({
      org_id: z.string().uuid(),
      number: z.string().trim().min(1, "Número de factura").max(60),
      concept: z.string().trim().max(200).optional(),
      amount_eur: z.coerce.number().min(0).max(1_000_000),
      issued_at: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal("")),
      file_path: z.string().min(5).max(300),
      status: z.enum(["pending", "paid"]).default("pending"),
      deposit_id: z.string().uuid().optional().or(z.literal("")),
    })
    .safeParse(Object.fromEntries(formData));
  if (!p.success) return { error: p.error.issues[0]?.message ?? "Revisa los campos" };
  const d = p.data;
  if (!d.file_path.startsWith(`orgs/${d.org_id}/facturas/`)) return { error: "Archivo no válido" };
  const admin = createAdminClient();
  if (d.deposit_id) {
    const { data: dep } = await admin.from("org_transactions").select("org_id, kind").eq("id", d.deposit_id).maybeSingle();
    if (!dep || dep.org_id !== d.org_id || dep.kind !== "deposit") return { error: "El ingreso elegido no es de esta organización." };
  }
  const cents = Math.round(d.amount_eur * 100);
  const { error } = await admin.from("org_invoices").insert({ org_id: d.org_id, number: d.number, concept: d.concept || null, amount_cents: cents, file_path: d.file_path, issued_at: d.issued_at || new Date().toISOString().slice(0, 10), status: d.status, deposit_id: d.deposit_id || null, created_by: s.userId });
  if (error) return { error: error.code === "23505" ? `Ya existe una factura con el número ${d.number}. Cada número se usa una sola vez.` : dbErrorMessage(error) };
  await log(s.userId, "org.invoice", "organization", d.org_id, { number: d.number, cents, deposit_id: d.deposit_id || null });
  // Aviso al equipo
  const { data: members } = await admin.from("organization_members").select("email, full_name").eq("org_id", d.org_id).eq("status", "active");
  const { data: org } = await admin.from("organizations").select("name").eq("id", d.org_id).maybeSingle();
  let sent = 0;
  for (const m of members ?? []) {
    const r = await sendEmail(simpleMail(m.email, `Nueva factura ${d.number} de Viralizamos`, `Hola ${m.full_name ?? ""}, hemos subido la factura ${d.number} (${formatMoney(cents)}) de ${org?.name ?? "tu organización"}. Puedes descargarla desde Saldo y facturas.`, { label: "Ver facturas", href: `${siteUrl()}/app/artista/dinero` }));
    if (r.ok) sent++;
  }
  revalidatePath(`/app/admin/artistas/${d.org_id}`);
  revalidatePath("/app/artista", "layout");
  const total = members?.length ?? 0;
  return { ok: true, info: total ? `Factura guardada. Aviso enviado a ${sent} de ${total} persona(s) del equipo.` : "Factura guardada (la organización no tiene equipo activo al que avisar)." };
}

/** Marca una factura como pagada o pendiente. Al marcarla pagada se puede enlazar con su ingreso. */
export async function setOrgInvoiceStatus(_prev: OrgState, formData: FormData): Promise<OrgState> {
  const s = await requireRole("admin");
  const p = z.object({ id: z.string().uuid(), org_id: z.string().uuid(), status: z.enum(["pending", "paid"]), deposit_id: z.string().uuid().optional().or(z.literal("")) }).safeParse(Object.fromEntries(formData));
  if (!p.success) return { error: "Datos no válidos" };
  const admin = createAdminClient();
  const { data: inv } = await admin.from("org_invoices").select("org_id, status, deposit_id").eq("id", p.data.id).maybeSingle();
  if (!inv || inv.org_id !== p.data.org_id) return { error: "Factura no encontrada." };
  if (inv.status === "void") return { error: "La factura está anulada." };
  if (p.data.deposit_id) {
    const { data: dep } = await admin.from("org_transactions").select("org_id, kind").eq("id", p.data.deposit_id).maybeSingle();
    if (!dep || dep.org_id !== p.data.org_id || dep.kind !== "deposit") return { error: "El ingreso elegido no es de esta organización." };
  }
  const deposit = p.data.status === "paid" ? p.data.deposit_id || inv.deposit_id : inv.deposit_id;
  const { error } = await admin.from("org_invoices").update({ status: p.data.status, deposit_id: deposit ?? null }).eq("id", p.data.id).eq("org_id", p.data.org_id).neq("status", "void");
  if (error) return { error: dbErrorMessage(error) };
  await log(s.userId, `org.invoice_${p.data.status}`, "organization", p.data.org_id, { invoice: p.data.id, deposit_id: deposit ?? null });
  revalidatePath(`/app/admin/artistas/${p.data.org_id}`);
  revalidatePath("/app/artista", "layout");
  return { ok: true, info: p.data.status === "paid" && !deposit ? "Marcada como pagada. Recuerda registrar el ingreso en «Saldo» para que cuente en el saldo de la organización." : undefined };
}

/** Anula una factura emitida (no se borra: se conserva el PDF y queda como anulada, con motivo). */
export async function voidOrgInvoice(_prev: OrgState, formData: FormData): Promise<OrgState> {
  const s = await requireRole("admin");
  const p = z.object({ id: z.string().uuid(), org_id: z.string().uuid(), reason: z.string().trim().min(3, "Escribe el motivo de la anulación").max(300) }).safeParse(Object.fromEntries(formData));
  if (!p.success) return { error: p.error.issues[0]?.message ?? "Datos no válidos" };
  const admin = createAdminClient();
  const { data: rows, error } = await admin
    .from("org_invoices")
    .update({ status: "void", voided_at: new Date().toISOString(), void_reason: p.data.reason })
    .eq("id", p.data.id)
    .eq("org_id", p.data.org_id)
    .neq("status", "void")
    .select("number");
  if (error) return { error: dbErrorMessage(error) };
  if (!rows?.length) return { error: "La factura no existe o ya está anulada." };
  await log(s.userId, "org.invoice_void", "organization", p.data.org_id, { invoice: p.data.id, number: rows[0].number, reason: p.data.reason });
  revalidatePath(`/app/admin/artistas/${p.data.org_id}`);
  revalidatePath("/app/artista", "layout");
  return { ok: true, info: "Factura anulada. Si corresponde, emite una factura rectificativa con un número nuevo." };
}
