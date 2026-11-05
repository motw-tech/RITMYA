import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { after } from "next/server";
import { logActivity, reportError } from "@/lib/db";
import { siteUrl } from "@/lib/env";
import { sendEmails, simpleMail, type MailContext } from "@/lib/email";
import { hello, lowerStart, upperStart, deliverableEmail } from "@/lib/notify-text";

/**
 * Datos de contacto y avisos por correo compartidos por el admin y los flujos de campaña (#190): una sola
 * implementación de "email y nombre de un usuario" y de "avisar al equipo de una organización".
 */

export { hello, deliverableEmail };

/**
 * Email (de Auth, sin pedir toda la lista de usuarios) y nombre visible: el de creador si lo tiene, si no el del perfil.
 * `email` es null si no tiene o si la cuenta está anonimizada por la baja; `error` = no se ha podido leer (reintentable).
 */
export async function userContact(id: string): Promise<{ email: string | null; name: string; error?: boolean }> {
  const admin = createAdminClient();
  const [{ data: users, error }, { data: c }, { data: p }] = await Promise.all([
    admin.rpc("auth_users_by_ids", { p_ids: [id] }),
    admin.from("creators").select("display_name").eq("user_id", id).maybeSingle(),
    admin.from("profiles").select("full_name").eq("id", id).maybeSingle(),
  ]);
  if (error) reportError("userContact", error, { id });
  return { email: deliverableEmail(users?.[0]?.email), name: c?.display_name || p?.full_name || "creador", ...(error ? { error: true } : {}) };
}

/**
 * Email de un usuario para los avisos programados: null si no tiene (o la cuenta está anonimizada o ya no existe) y
 * LANZA si no se ha podido leer, para que el aviso se reintente (sendOnce en src/lib/cron/run.ts).
 */
export async function userEmail(id: string): Promise<string | null> {
  const { data, error } = await createAdminClient().auth.admin.getUserById(id);
  if (error) {
    if ((error as { status?: number }).status === 404) return null;
    throw new Error(`No se ha podido leer el email del usuario ${id}: ${error.message}`);
  }
  return deliverableEmail(data?.user?.email);
}

export interface NotifyResult {
  sent: number;
  total: number;
  failed: number;
  skipped: number;
  errors: string[];
}

const relHref = (href: string) => (href.startsWith(siteUrl()) ? href.slice(siteUrl().length) || "/" : href);

export interface NotifyOrgOptions {
  /** Tipo de la notificación del panel (org_notifications.kind). */
  kind?: string;
  /** Solo a los responsables (owner), p. ej. avisos de bolsa. */
  onlyOwners?: boolean;
  /** Correo solo a quien puede decidir vídeos: responsables y miembros con el permiso (S3-4). El aviso del panel lo ve todo el equipo. */
  onlyVideoReviewers?: boolean;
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
 * notificación en el panel y email a cada miembro activo (o solo a los responsables), uno detrás de otro.
 * El texto vale en los dos sitios: en el panel empieza en mayúscula y en el email va tras «Hola Ana, ».
 */
export async function notifyOrg(orgId: string, subject: string, text: string, href: string, opts: NotifyOrgOptions = {}): Promise<NotifyResult> {
  const admin = createAdminClient();
  const rel = relHref(href);
  if (opts.panel !== false) {
    const { error: nErr } = await admin.from("org_notifications").insert({ org_id: orgId, kind: opts.kind ?? "info", title: subject.slice(0, 200), body: upperStart(text).slice(0, 2000), href: rel });
    if (nErr) reportError("notifyOrg: notificación", nErr, { orgId });
  }
  const none: NotifyResult = { sent: 0, total: 0, failed: 0, skipped: 0, errors: [] };
  if (opts.email === false) return none;
  let q = admin.from("organization_members").select("email, full_name").eq("org_id", orgId).eq("status", "active");
  if (opts.onlyOwners) q = q.eq("role", "owner");
  else if (opts.onlyVideoReviewers) q = q.or("role.eq.owner,can_review_videos.eq.true");
  const { data: members, error } = await q;
  if (error) {
    reportError("notifyOrg: miembros", error, { orgId });
    return { ...none, errors: ["No se pudo leer el equipo"] };
  }
  const abs = rel.startsWith("/") ? `${siteUrl()}${rel}` : rel;
  const mails = (members ?? []).flatMap((m) => {
    const to = deliverableEmail(m.email);
    return to ? [simpleMail(to, subject, hello(m.full_name, lowerStart(text)), { label: opts.label ?? "Ver en mi panel", href: abs }, opts.template ?? "org.notice")] : [];
  });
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
