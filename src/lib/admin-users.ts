import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { authErrorEs } from "@/lib/auth-errors";
import { safeNext } from "@/lib/safe-next";
import { sendEmail, simpleMail } from "@/lib/email";
import type { UserRole } from "@/lib/database.types";
import { siteUrl } from "@/lib/env";
import { logActivity } from "@/lib/db";
import { accountHintSecret, maskEmail, signAccountHintWith } from "@/lib/account-hint";
import { isReservedAdminEmail, parseAdminEmails } from "@/lib/session-guard";

/**
 * Marca que la persona ha elegido su contraseña (16/11/2026). Las cuentas creadas desde el panel llevan una contraseña
 * aleatoria de Supabase que nadie conoce; la base de datos solo las da por «con contraseña» con esta marca
 * (20261116170000_contrasena_elegida.sql). Sin errores: si falla, como mucho vuelve a ver el aviso de crearla.
 */
export async function markPasswordSet(userId: string): Promise<void> {
  try {
    const admin = createAdminClient();
    const { data } = await admin.auth.admin.getUserById(userId);
    const meta = (data.user?.app_metadata ?? {}) as Record<string, unknown>;
    if (meta.created_by !== "panel" || meta.password_set === true) return;
    await admin.auth.admin.updateUserById(userId, { app_metadata: { ...meta, password_set: true } });
  } catch (e) {
    console.warn("[auth] no se pudo marcar la contraseña como elegida", e instanceof Error ? e.message : e);
  }
}

export interface AccountByEmail {
  id: string;
  email: string;
  confirmed: boolean;
  hasPassword: boolean;
  /** Rol del perfil (null si la cuenta de auth existe pero aún no tiene perfil). */
  role: UserRole | null;
  createdAt: string;
}

/** Busca una cuenta por email sin paginar listUsers (función SQL find_user_by_email, solo service_role). */
export async function findAccountByEmail(emailRaw: string): Promise<AccountByEmail | null> {
  const { data, error } = await createAdminClient().rpc("find_user_by_email", { p_email: emailRaw.trim().toLowerCase() });
  if (error) throw new Error("No se pudo comprobar el email. Inténtalo de nuevo.");
  const u = data?.[0];
  return u ? { id: u.id, email: u.email, confirmed: !!u.email_confirmed_at, hasPassword: u.has_password, role: u.role, createdAt: u.created_at } : null;
}

export { maskEmail };

/** ¿Email de ADMIN_EMAILS? Esas cuentas no se crean ni se abren desde el panel (se ascenderían a admin). */
export const isAdminEmail = (email: string) => isReservedAdminEmail(email, parseAdminEmails(process.env.ADMIN_EMAILS));
const RESERVED = "Ese email está reservado para administradores. Usa otro.";

/**
 * Enlace propio a la página intermedia /auth/confirmar: se abre en cualquier navegador (no depende de PKCE)
 * y el token solo se gasta al pulsar "Entrar", así que las previsualizaciones de WhatsApp o del correo no lo consumen.
 */
export function confirmLink(tokenHash: string, type: string, next = "/app", accountEmail?: string): string {
  const params = new URLSearchParams({ token_hash: tokenHash, type, next: safeNext(next) });
  // «Vas a entrar como m***@…»: firmado y atado a este token (la página no enseña un `cuenta` sin firma).
  if (accountEmail) {
    const hint = signAccountHintWith(accountHintSecret(), tokenHash, accountEmail);
    params.set("cuenta", hint.cuenta);
    params.set("cf", hint.cf);
  }
  return `${siteUrl()}/auth/confirmar?${params.toString()}`;
}

/**
 * Crea un usuario desde el admin (o devuelve el existente con `existed: true` y su rol, sin tocarlo).
 * El rol va en app_metadata (no lo puede cambiar el usuario); el trigger handle_new_user lo lee de ahí.
 * Con `invite` se le envía por email un enlace para entrar y crear su contraseña; sin él, la cuenta queda
 * confirmada y la persona entrará con el enlace de acceso, con "enlace por email" o recuperando la contraseña.
 * Nunca con un email de ADMIN_EMAILS, y la cuenta queda marcada (`app_metadata.created_by`) para que no se ascienda a admin.
 */
export async function createUserAsAdmin(opts: { email: string; fullName: string; role: Exclude<UserRole, "admin">; invite: boolean; inviteMail?: { subject: string; text: string; label: string; next: string } }): Promise<{ userId: string; existed: boolean; role: UserRole | null; mailed?: boolean }> {
  const admin = createAdminClient();
  const email = opts.email.trim().toLowerCase();
  if (isAdminEmail(email)) throw new Error(RESERVED);

  const existing = await findAccountByEmail(email);
  if (existing) {
    // Invitación repetida a alguien que nunca llegó a entrar (el enlace anterior caducó): sin un enlace nuevo no
    // tendría forma de entrar, porque la cuenta no tiene contraseña. Se le manda uno de un solo uso.
    if (opts.invite && opts.inviteMail && existing.role === opts.role) {
      const { data: u } = await admin.auth.admin.getUserById(existing.id);
      if (u.user && !u.user.email_confirmed_at && !u.user.last_sign_in_at) {
        const { data, error } = await admin.auth.admin.generateLink({ type: "magiclink", email });
        if (!error && data.properties?.hashed_token) {
          const m = opts.inviteMail;
          const r = await sendEmail(simpleMail(email, m.subject, m.text, { label: m.label, href: confirmLink(data.properties.hashed_token, data.properties.verification_type, m.next, email) }));
          return { userId: existing.id, existed: true, role: existing.role, mailed: r.ok };
        }
      }
    }
    return { userId: existing.id, existed: true, role: existing.role };
  }

  if (opts.invite) {
    const { data, error } = await admin.auth.admin.generateLink({ type: "invite", email, options: { data: { full_name: opts.fullName } } });
    if (error || !data.user || !data.properties?.hashed_token) throw new Error(authErrorEs(error, "No se pudo invitar a ese email."));
    await admin.auth.admin.updateUserById(data.user.id, { app_metadata: { role: opts.role, created_by: "panel" } });
    // `inviteMail`: texto propio (p. ej. la invitación de un responsable a su equipo, S3-3).
    const m = opts.inviteMail;
    const link = confirmLink(data.properties.hashed_token, data.properties.verification_type, m?.next ?? "/app", email);
    const r = await sendEmail(
      m
        ? simpleMail(email, m.subject, m.text, { label: m.label, href: link })
        : simpleMail(email, "Te damos la bienvenida a Ritmya", `Hola ${opts.fullName}, te hemos creado una cuenta en Ritmya. Entra con el botón de abajo (enlace de un solo uso, caduca en 1 hora) y crea tu contraseña desde Mi cuenta.`, { label: "Entrar en Ritmya", href: link }),
    );
    return { userId: data.user.id, existed: false, role: null, mailed: r.ok };
  }

  const { data, error } = await admin.auth.admin.createUser({
    email,
    email_confirm: true,
    user_metadata: { full_name: opts.fullName },
    app_metadata: { role: opts.role, created_by: "panel" },
  });
  if (error || !data.user) throw new Error(authErrorEs(error, "No se pudo crear el usuario."));
  return { userId: data.user.id, existed: false, role: null };
}

/**
 * Se asegura de que el perfil exista (lo crea el trigger; si faltara, lo crea aquí) y, si es creador, de que tenga
 * su ficha (la tabla `artists` está obsoleta: los artistas viven en organizations/organization_members). Nunca cambia el rol ni el nombre de una cuenta existente; solo corrige el rol de una
 * cuenta que se acaba de crear en esta misma operación (`created: true`). Devuelve el rol final.
 */
export async function ensureProfile(userId: string, role: Exclude<UserRole, "admin">, fullName: string, opts: { created?: boolean } = {}): Promise<UserRole | null> {
  const admin = createAdminClient();
  let current: { role: UserRole } | null = null;
  for (let i = 0; i < 5; i++) {
    const { data } = await admin.from("profiles").select("role").eq("id", userId).maybeSingle();
    current = data;
    if (data) break;
    await new Promise((r) => setTimeout(r, 150));
  }
  if (!current) {
    const { error } = await admin.from("profiles").upsert({ id: userId, role, full_name: fullName }, { onConflict: "id", ignoreDuplicates: true });
    if (error) throw new Error("No se pudo crear el perfil.");
    current = { role };
  } else if (opts.created && current.role !== role && current.role !== "admin") {
    // Cuenta recién creada aquí con un trigger que aún no lee app_metadata: la dejamos con el rol pedido.
    await admin.from("profiles").update({ role }).eq("id", userId);
    // El rol también en app_metadata (lo leen handle_new_user y createMissingProfile; el usuario no lo puede cambiar).
    await admin.auth.admin.updateUserById(userId, { app_metadata: { role } });
    if (role === "artist") await admin.from("creators").delete().eq("user_id", userId);
    current = { role };
  }
  if (current.role === "creator" && role === "creator") await admin.from("creators").upsert({ user_id: userId, display_name: fullName }, { onConflict: "user_id", ignoreDuplicates: true });
  return current.role;
}

/**
 * Enlace de acceso de un solo uso para que un creador o un miembro de una organización entre sin contraseña
 * (para enviárselo por WhatsApp o email). Nunca para administradores ni para emails sin cuenta (no crea cuentas).
 * Queda registrado en activity_log con quién lo generó.
 *
 * `kind: "password"` (16/11/2026): enlace de recuperación que lleva directo a crear la contraseña (/auth/nueva-contrasena),
 * sin email. Hace falta porque Supabase puede guardar una contraseña interna en cuentas creadas desde el admin o que
 * entran con enlace: la cuenta figura «con contraseña» aunque la persona nunca la eligió, y Mi cuenta le pide la actual.
 */
export async function accessLinkFor(emailRaw: string, next: string, actorId: string, kind: "access" | "password" = "access"): Promise<string> {
  const admin = createAdminClient();
  const acc = await findAccountByEmail(emailRaw);
  if (!acc) throw new Error("No hay ninguna cuenta con ese email.");
  if (acc.role === "admin" || isAdminEmail(acc.email)) throw new Error("No se generan enlaces de acceso para cuentas de administrador.");
  if (acc.role !== "creator" && acc.role !== "artist") throw new Error("Esa cuenta aún no tiene perfil.");
  if (acc.role === "creator") {
    // Una cuenta dada de baja no vuelve a abrirse (misma marca que lee la base de datos).
    const { data: gone, error: goneError } = await admin.rpc("creator_deleted", { p_creator: acc.id });
    if (goneError) throw new Error("No se ha podido comprobar la cuenta. Inténtalo de nuevo.");
    if (gone) throw new Error("Ese creador dio de baja su cuenta: no se generan enlaces de acceso.");
  }
  if (acc.role === "artist") {
    const { count } = await admin.from("organization_members").select("id", { count: "exact", head: true }).eq("user_id", acc.id).neq("status", "removed");
    if (!count) throw new Error("Esa cuenta no pertenece a ninguna organización.");
  }
  const { data, error } = await admin.auth.admin.generateLink({ type: kind === "password" ? "recovery" : "magiclink", email: acc.email });
  if (error || !data.properties?.hashed_token) throw new Error(authErrorEs(error, "No se pudo generar el enlace."));
  const dest = safeNext(next);
  // Sin rastro no hay enlace (#345): un enlace de acceso a la cuenta de otra persona siempre queda registrado.
  if (!(await logActivity(actorId, kind === "password" ? "auth.password_link_generated" : "auth.access_link_generated", "profile", acc.id, { email: acc.email, role: acc.role, next: dest }))) {
    throw new Error("No se ha podido registrar el enlace de acceso en la actividad: por seguridad no se entrega. Inténtalo de nuevo.");
  }
  return confirmLink(data.properties.hashed_token, data.properties.verification_type, dest, acc.email);
}
