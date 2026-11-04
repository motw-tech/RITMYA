import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { after } from "next/server";
import { logActivity, reportError } from "@/lib/db";
import { siteUrl } from "@/lib/env";
import { sendEmails, simpleMail, type MailContext } from "@/lib/email";

/**
 * Datos de contacto y avisos por correo compartidos por el admin y los flujos de campaña (#190): una sola
 * implementación de "email y nombre de un usuario" y de "avisar al equipo de una organización".
 */

/** Email (de Auth, sin pedir toda la lista de usuarios) y nombre visible: el de creador si lo tiene, si no el del perfil. */
export async function userContact(id: string): Promise<{ email: string | null; name: string }> {
  const admin = createAdminClient();
  const [{ data: users, error }, { data: c }, { data: p }] = await Promise.all([
    admin.rpc("auth_users_by_ids", { p_ids: [id] }),
    admin.from("creators").select("display_name").eq("user_id", id).maybeSingle(),
    admin.from("profiles").select("full_name").eq("id", id).maybeSingle(),
  ]);
  if (error) reportError("userContact", error, { id });
  return { email: users?.[0]?.email ?? null, name: c?.display_name || p?.full_name || "creador" };
}

export interface NotifyResult {
  sent: number;
  total: number;
  failed: number;
  skipped: number;
  errors: string[];
}

/** "Hola Ana, …" o "Hola, …" si no hay nombre (#253). */
export const hello = (name: string | null | undefined, text: string) => `Hola${name?.trim() ? ` ${name.trim().split(" ")[0]}` : ""}, ${text}`;

const relHref = (href: string) => (href.startsWith(siteUrl()) ? href.slice(siteUrl().length) || "/" : href);

export interface NotifyOrgOptions {
  /** Tipo de la notificación del panel (org_notifications.kind). */
  kind?: string;
  /** Solo a los responsables (owner), p. ej. avisos de bolsa. */
  onlyOwners?: boolean;
  /** false: solo notificación en el panel. */
  email?: boolean;
  /** false: solo email (la notificación ya la crea un trigger). */
  panel?: boolean;
  label?: string;
  template?: string;
  context?: MailContext;
  /** true: espera a los correos y devuelve el resultado (el admin lo enseña); si no, se envían tras responder. */
  wait?: boolean;
}

/**
 * Aviso al equipo de una organización (una sola implementación para el admin y los flujos de campaña, #190 #246):
 * notificación en el panel y email a cada miembro activo (o solo a los responsables), en paralelo.
 */
export async function notifyOrg(orgId: string, subject: string, text: string, href: string, opts: NotifyOrgOptions = {}): Promise<NotifyResult> {
  const admin = createAdminClient();
  const rel = relHref(href);
  if (opts.panel !== false) {
    const { error: nErr } = await admin.from("org_notifications").insert({ org_id: orgId, kind: opts.kind ?? "info", title: subject.slice(0, 200), body: text.slice(0, 2000), href: rel });
    if (nErr) reportError("notifyOrg: notificación", nErr, { orgId });
  }
  const none: NotifyResult = { sent: 0, total: 0, failed: 0, skipped: 0, errors: [] };
  if (opts.email === false) return none;
  let q = admin.from("organization_members").select("email, full_name").eq("org_id", orgId).eq("status", "active");
  if (opts.onlyOwners) q = q.eq("role", "owner");
  const { data: members, error } = await q;
  if (error) {
    reportError("notifyOrg: miembros", error, { orgId });
    return { ...none, errors: ["No se pudo leer el equipo"] };
  }
  const abs = rel.startsWith("/") ? `${siteUrl()}${rel}` : rel;
  const mails = (members ?? []).map((m) => simpleMail(m.email, subject, hello(m.full_name, text), { label: opts.label ?? "Ver en mi panel", href: abs }, opts.template ?? "org.notice"));
  const ctx: MailContext = { org_id: orgId, ...opts.context };
  if (opts.wait) return sendEmails(mails, ctx);
  if (mails.length) {
    after(async () => {
      const r = await sendEmails(mails, ctx);
      if (r.failed) await logActivity(null, "email.failed", "email", `org:${orgId}`, { errors: r.errors });
    });
  }
  return { ...none, total: mails.length };
}
