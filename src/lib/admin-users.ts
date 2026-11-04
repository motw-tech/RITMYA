import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { authErrorEs } from "@/lib/auth-errors";
import { safeNext } from "@/lib/safe-next";
import { sendEmail, simpleMail } from "@/lib/email";
import type { UserRole } from "@/lib/database.types";
import { siteUrl } from "@/lib/env";
import { logActivity } from "@/lib/db";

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

/** "marco@majotek.com" → "m***@majotek.com" (para enseñar con qué cuenta se va a entrar sin mostrar el email entero). */
export function maskEmail(email: string): string {
  const [user, domain] = email.split("@");
  if (!domain) return "";
  return `${user.slice(0, 1)}***@${domain}`;
}

/**
 * Enlace propio a la página intermedia /auth/confirmar: se abre en cualquier navegador (no depende de PKCE)
 * y el token solo se gasta al pulsar "Entrar", así que las previsualizaciones de WhatsApp o del correo no lo consumen.
 */
export function confirmLink(tokenHash: string, type: string, next = "/app", account?: string): string {
  const params = new URLSearchParams({ token_hash: tokenHash, type, next: safeNext(next) });
  if (account) params.set("cuenta", account);
  return `${siteUrl()}/auth/confirmar?${params.toString()}`;
}

/**
 * Crea un usuario desde el admin (o devuelve el existente con `existed: true` y su rol, sin tocarlo).
 * El rol va en app_metadata (no lo puede cambiar el usuario); el trigger handle_new_user lo lee de ahí.
 * Con `invite` se le envía por email un enlace para entrar y crear su contraseña; sin él, la cuenta queda
 * confirmada y la persona entrará con el enlace de acceso, con "enlace por email" o recuperando la contraseña.
 */
export async function createUserAsAdmin(opts: { email: string; fullName: string; role: Exclude<UserRole, "admin">; invite: boolean }): Promise<{ userId: string; existed: boolean; role: UserRole | null; mailed?: boolean }> {
  const admin = createAdminClient();
  const email = opts.email.trim().toLowerCase();

  const existing = await findAccountByEmail(email);
  if (existing) return { userId: existing.id, existed: true, role: existing.role };

  if (opts.invite) {
    const { data, error } = await admin.auth.admin.generateLink({ type: "invite", email, options: { data: { full_name: opts.fullName } } });
    if (error || !data.user || !data.properties?.hashed_token) throw new Error(authErrorEs(error, "No se pudo invitar a ese email."));
    await admin.auth.admin.updateUserById(data.user.id, { app_metadata: { role: opts.role } });
    const link = confirmLink(data.properties.hashed_token, data.properties.verification_type, "/app", maskEmail(email));
    const r = await sendEmail(
      simpleMail(email, "Te damos la bienvenida a Viralizamos", `Hola ${opts.fullName}, te hemos creado una cuenta en Viralizamos. Entra con el botón de abajo (enlace de un solo uso, caduca en 1 hora) y crea tu contraseña desde Mi cuenta.`, { label: "Entrar en Viralizamos", href: link }),
    );
    return { userId: data.user.id, existed: false, role: null, mailed: r.ok };
  }

  const { data, error } = await admin.auth.admin.createUser({
    email,
    email_confirm: true,
    user_metadata: { full_name: opts.fullName },
    app_metadata: { role: opts.role },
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
 */
export async function accessLinkFor(emailRaw: string, next: string, actorId: string): Promise<string> {
  const admin = createAdminClient();
  const acc = await findAccountByEmail(emailRaw);
  if (!acc) throw new Error("No hay ninguna cuenta con ese email.");
  if (acc.role === "admin") throw new Error("No se generan enlaces de acceso para cuentas de administrador.");
  if (acc.role !== "creator" && acc.role !== "artist") throw new Error("Esa cuenta aún no tiene perfil.");
  if (acc.role === "artist") {
    const { count } = await admin.from("organization_members").select("id", { count: "exact", head: true }).eq("user_id", acc.id).neq("status", "removed");
    if (!count) throw new Error("Esa cuenta no pertenece a ninguna organización.");
  }
  const { data, error } = await admin.auth.admin.generateLink({ type: "magiclink", email: acc.email });
  if (error || !data.properties?.hashed_token) throw new Error(authErrorEs(error, "No se pudo generar el enlace."));
  const dest = safeNext(next);
  // Sin rastro no hay enlace (#345): un enlace de acceso a la cuenta de otra persona siempre queda registrado.
  if (!(await logActivity(actorId, "auth.access_link_generated", "profile", acc.id, { email: acc.email, role: acc.role, next: dest }))) {
    throw new Error("No se ha podido registrar el enlace de acceso en la actividad: por seguridad no se entrega. Inténtalo de nuevo.");
  }
  return confirmLink(data.properties.hashed_token, data.properties.verification_type, dest, maskEmail(acc.email));
}
