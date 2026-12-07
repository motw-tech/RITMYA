"use server";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { adminEmails, contactReplyMail, mailInfo, sendEmail } from "@/lib/email";
import { getPanelContent } from "@/lib/config";
import { dbErrorMessage } from "@/lib/db";
import { audit } from "@/lib/audit";
import { permissionError } from "@/lib/admin-permissions";
import { invalid, uuid, z } from "@/lib/validation";
import type { ActionState } from "@/lib/action-state";
import { inviteMember } from "../artistas/actions";

const revalidate = () => {
  revalidatePath("/app/admin/mensajes");
  revalidatePath("/app/admin");
};

/**
 * Cierra un mensaje (sin responder) o lo reabre. Queda quién y cuándo (#177). El estado de la incidencia (C14) sigue a
 * handled en la base de datos (contact_messages_status_sync): cerrada, o respondida si ya tenía respuesta.
 */
export async function setHandled(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "platform.manage");
  if (denied) return { error: denied };
  const p = z.object({ id: uuid(), handled: z.enum(["1", "0"]) }).safeParse(Object.fromEntries(formData));
  if (!p.success) return invalid(p.error);
  const handled = p.data.handled === "1";
  const { data, error } = await createAdminClient()
    .from("contact_messages")
    .update({ handled, handled_by: handled ? s.userId : null, handled_at: handled ? new Date().toISOString() : null })
    .eq("id", p.data.id)
    .select("id, email, kind");
  if (error) return { error: dbErrorMessage(error) };
  if (!data?.length) return { error: "Mensaje no encontrado." };
  await audit(s.userId, handled ? "contact.closed" : "contact.reopened", "contact_message", p.data.id, { email: data[0].email, kind: data[0].kind });
  revalidate();
  return { ok: true, info: handled ? "Cerrado." : "Reabierto." };
}

/**
 * Responde desde el admin con Resend: la respuesta se guarda y el mensaje queda respondido (#177). Si lo abrió un
 * creador desde su panel (user_id, C14), la ve en Ayuda → Tus incidencias aunque el correo falle.
 */
export async function replyToMessage(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "platform.manage");
  if (denied) return { error: denied };
  const p = z.object({ id: uuid(), body: z.string().trim().min(2, "Escribe la respuesta.").max(5000) }).safeParse(Object.fromEntries(formData));
  if (!p.success) return invalid(p.error, { body: "Respuesta" });
  const admin = createAdminClient();
  const { data: m, error: readError } = await admin.from("contact_messages").select("id, name, email, message, user_id").eq("id", p.data.id).maybeSingle();
  if (readError) return { error: dbErrorMessage(readError) };
  if (!m) return { error: "Mensaje no encontrado." };
  // Las respuestas del cliente van al email de soporte (o al primer admin), no al remitente técnico.
  const panel = await getPanelContent();
  const replyTo = panel.support_email || adminEmails()[0] || undefined;
  const r = await sendEmail(contactReplyMail(m.email, m.name, p.data.body, m.message, replyTo), { contact_message_id: m.id });
  const { error } = await admin.from("contact_replies").insert({ message_id: m.id, author_id: s.userId, body: p.data.body, email_status: r.ok ? "sent" : r.skipped ? "skipped" : "failed", email_error: r.error ?? null });
  if (error) return { error: dbErrorMessage(error) };
  const seenInPanel = !!m.user_id;
  if (r.ok || seenInPanel) await admin.from("contact_messages").update({ status: "answered", handled_by: s.userId, handled_at: new Date().toISOString() }).eq("id", m.id);
  await audit(s.userId, "contact.replied", "contact_message", m.id, { email: m.email, sent: r.ok, error: r.error ?? null });
  revalidate();
  if (m.user_id) revalidatePath("/app/creador/ayuda");
  if (r.ok) return { ok: true, info: `${mailInfo(r, m.email)} Mensaje respondido.${seenInPanel ? " También lo ve en su panel." : ""}` };
  return seenInPanel ? { ok: true, info: `${mailInfo(r, m.email)} Lo ve en su panel (Ayuda → Tus incidencias): queda respondido.` } : { error: `${mailInfo(r, m.email)} La respuesta queda guardada; el mensaje sigue pendiente.` };
}

/** Datos de una petición «invitar al equipo» del panel del artista: «Org: dar acceso a Nombre (email).» */
function parseTeamRequest(message: string): { name: string; email: string } | null {
  const m = /dar acceso a (.+?) \(([^()\s]+@[^()\s]+)\)/.exec(message);
  return m ? { name: m[1].trim(), email: m[2].trim().toLowerCase() } : null;
}

/** Acción rápida para «invitar al equipo»: invita a la persona en la organización de quien lo pidió (#177). */
export async function inviteFromMessage(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const s = await requireRole("admin");
  const p = z.object({ id: uuid() }).safeParse(Object.fromEntries(formData));
  if (!p.success) return invalid(p.error);
  const admin = createAdminClient();
  const { data: m } = await admin.from("contact_messages").select("id, email, kind, message").eq("id", p.data.id).maybeSingle();
  if (!m || m.kind !== "invitar al equipo") return { error: "Ese mensaje no es una petición de acceso al equipo." };
  const req = parseTeamRequest(m.message);
  if (!req) return { error: "No se entiende el nombre y el email de la petición: invítalo desde la organización." };
  // La organización sale de quien lo pidió (miembro activo), no del texto del mensaje.
  const { data: member } = await admin.from("organization_members").select("org_id").eq("email", m.email.toLowerCase()).eq("status", "active").limit(2);
  if (!member?.length) return { error: "Quien lo pide ya no está en ninguna organización: revísalo a mano." };
  if (member.length > 1) return { error: "Quien lo pide está en varias organizaciones: invítalo desde la que corresponda." };
  const fd = new FormData();
  fd.set("org_id", member[0].org_id);
  fd.set("full_name", req.name);
  fd.set("email", req.email);
  fd.set("role", "member");
  fd.set("send_mail", "1");
  const r = await inviteMember({}, fd);
  if (r.error) return r;
  await admin.from("contact_messages").update({ handled: true, handled_by: s.userId, handled_at: new Date().toISOString() }).eq("id", m.id);
  revalidate();
  return { ...r, info: `${req.name} invitado. ${r.info ?? ""}`.trim() };
}
