import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { reportError } from "@/lib/db";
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

/** Avisa por correo, en paralelo, a todo el equipo activo de una organización. */
export async function notifyOrg(orgId: string, subject: string, text: string, href: string, opts: { label?: string; template?: string; context?: MailContext } = {}): Promise<NotifyResult> {
  const admin = createAdminClient();
  const { data: members, error } = await admin.from("organization_members").select("email, full_name").eq("org_id", orgId).eq("status", "active");
  if (error) {
    reportError("notifyOrg: miembros", error, { orgId });
    return { sent: 0, total: 0, failed: 0, skipped: 0, errors: ["No se pudo leer el equipo"] };
  }
  return sendEmails(
    (members ?? []).map((m) => simpleMail(m.email, subject, `Hola ${m.full_name ?? ""}, ${text}`, { label: opts.label ?? "Ver en mi panel", href }, opts.template ?? "org.notice")),
    { org_id: orgId, ...opts.context },
  );
}
