import "server-only";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import type { User } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { readViewAs, VIEW_AS_COOKIE } from "@/lib/view-as-cookie";
import { safeNext } from "@/lib/safe-next";
import { termsPending } from "@/lib/terms";
import type { Profile, UserRole } from "@/lib/database.types";
import { amrWithin } from "@/lib/auth-amr";
import { subFromAuthCookies } from "@/lib/session-cookie";
import { logActivity } from "@/lib/db";
import { hasPermission } from "@/lib/admin-permissions";
import { canPromoteFromAdminEmails, isReservedAdminEmail, isWriteRequest, parseAdminEmails } from "@/lib/session-guard";

export interface SessionInfo {
  userId: string;
  email: string;
  profile: Profile;
  /** Admin viendo el panel de otro usuario (solo lectura). */
  viewingAs?: { adminId: string; adminEmail: string };
}

/**
 * Sesión verificada de la cookie (getClaims): con claves de firma asimétricas en Supabase (Settings → JWT Keys) se
 * comprueba aquí mismo, sin ir al servidor de Auth; con la clave antigua (HS256), Supabase la comprueba por red (como
 * getUser). Es lo que usan las páginas normales (13/11/2026: antes cada página iba dos veces al servidor de Auth).
 * No ve sesiones cerradas en otro dispositivo hasta que caduca el token (1 h); las cuentas suspendidas o borradas sí,
 * por su perfil.
 */
export const getAuthClaims = cache(async (): Promise<{ sub: string; email: string } | null> => {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const c = data?.claims;
  return c?.sub ? { sub: c.sub, email: typeof c.email === "string" ? c.email : "" } : null;
});

/** Usuario de Supabase Auth verificado contra el servidor de Auth (red). Solo donde hacen falta sus datos completos. */
export const getAuthUser = cache(async (): Promise<User | null> => {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user;
});

/**
 * ADMIN_EMAILS sirve para dar de alta al primer admin (bootstrap). Solo promociona si:
 * el email está confirmado por el propio usuario, la cuenta aún no es admin, no se le ha revocado
 * (app_metadata.admin_revoked) y no la creó ni invitó un admin u organización desde el panel (canPromoteFromAdminEmails).
 * Cada promoción queda en activity_log. Cómo revocar un admin: README → "Administradores".
 */
async function promoteFromAdminEmails(user: User, profile: Profile): Promise<Profile> {
  if (profile.role === "admin") return profile;
  if (!canPromoteFromAdminEmails(user, parseAdminEmails(process.env.ADMIN_EMAILS))) return profile;
  const admin = createAdminClient();
  // Solo el primer admin entra con todos los permisos. Si ya hay alguno activo, el nuevo entra con solo lectura y se
  // avisa a quien gestiona los admins para que le dé los permisos que toquen (o lo revoque).
  const { data: current, error: readError } = await admin.from("profiles").select("id, admin_permissions").eq("role", "admin").eq("status", "active");
  if (readError) {
    console.error("[auth] no se pudo comprobar si ya hay admins", user.id, readError.message);
    return profile;
  }
  const first = !current?.length;
  const permissions: string[] | null = first ? null : [];
  const { error } = await admin.from("profiles").update({ role: "admin", admin_permissions: permissions }).eq("id", user.id);
  if (error) {
    console.error("[auth] no se pudo promocionar a admin", user.id, error.message);
    return profile;
  }
  await admin.auth.admin.updateUserById(user.id, { app_metadata: { role: "admin" } });
  // La ficha de creador que creó el trigger sobra si nunca se usó.
  await admin.from("creators").delete().eq("user_id", user.id).eq("review_status", "incomplete");
  await logActivity(user.id, "auth.admin_promoted", "profile", user.id, { email: user.email, source: "ADMIN_EMAILS", previous_role: profile.role, created_at: user.created_at, email_confirmed_at: user.email_confirmed_at, admin_permissions: permissions });
  if (!first) await notifyAdminManagers((current ?? []).filter((a) => hasPermission({ role: "admin", admin_permissions: a.admin_permissions }, "admins.manage")).map((a) => a.id), user.email ?? user.id);
  return { ...profile, role: "admin", admin_permissions: permissions };
}

/** Aviso por correo a quien gestiona los admins: alguien ha entrado como admin por ADMIN_EMAILS (con solo lectura). */
async function notifyAdminManagers(ids: string[], email: string) {
  if (!ids.length) return;
  try {
    const [{ authEmails }, { sendEmails, simpleMail }, { siteUrl }] = await Promise.all([import("@/lib/admin-data"), import("@/lib/email"), import("@/lib/env")]);
    const to = [...(await authEmails(ids)).values()].filter(Boolean);
    await sendEmails(to.map((m) => simpleMail(m, "Nuevo admin por ADMIN_EMAILS", `${email} ha entrado como admin porque su email está en ADMIN_EMAILS. Tiene solo lectura: dale los permisos que necesite en «Admins y permisos» o revócalo si no lo esperabas.`, { label: "Admins y permisos", href: `${siteUrl()}/app/admin/equipo` }, "admin.security")));
  } catch (e) {
    console.error("[auth] no se pudo avisar del nuevo admin", e instanceof Error ? e.message : e);
  }
}

/** El trigger handle_new_user no creó el perfil (muy raro). Rol solo de app_metadata (no editable por el usuario) y nunca admin. */
async function createMissingProfile(user: User): Promise<Profile | null> {
  const admin = createAdminClient();
  const fromApp = user.app_metadata?.role;
  const role: Exclude<UserRole, "admin"> = fromApp === "artist" ? "artist" : "creator";
  const name = (user.user_metadata?.full_name as string | undefined)?.slice(0, 120) || user.email?.split("@")[0] || null;
  const { error } = await admin.from("profiles").upsert({ id: user.id, role, full_name: name }, { onConflict: "id", ignoreDuplicates: true });
  if (error) console.error("[auth] no se pudo crear el perfil que faltaba", user.id, error.message);
  const { data: profile, error: e2 } = await admin.from("profiles").select("*").eq("id", user.id).maybeSingle();
  if (e2) console.error("[auth] no se pudo leer el perfil", user.id, e2.message);
  if (!profile) return null;
  // Los artistas no tienen ficha propia (la tabla artists está obsoleta): su organización la crea el admin.
  const r = profile.role === "creator" ? await admin.from("creators").upsert({ user_id: user.id, display_name: name }, { onConflict: "user_id", ignoreDuplicates: true }) : { error: null };
  if (r.error) console.error("[auth] no se pudo crear la ficha del perfil", user.id, r.error.message);
  return profile;
}

/** ¿La sesión del admin cumple el nivel de verificación exigido? (aal2 si tiene MFA, o si REQUIRE_ADMIN_MFA=true). */
export const adminMfaStatus = cache(async (): Promise<{ ok: boolean; enrolled: boolean; current: string | null }> => {
  const user = await getAuthUser();
  if (!user) return { ok: false, enrolled: false, current: null };
  // Los factores salen del usuario verificado por el servidor (getUser), no de la cookie.
  const enrolled = (user.factors ?? []).some((f) => f.status === "verified" && f.factor_type === "totp");
  const supabase = await createClient();
  const { data } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  const current = data?.currentLevel ?? null;
  const required = enrolled || process.env.REQUIRE_ADMIN_MFA === "true";
  return { ok: !required || current === "aal2", enrolled, current };
});

/**
 * Id (`sub`) del token de la cookie, SIN verificar: solo sirve para adelantar la lectura del perfil mientras getUser()
 * valida la sesión. No se usa getClaims(): con claves simétricas (HS256) llama por dentro a getUser() y serializaría
 * dos viajes al servidor de Auth. Se lee de la cookie, sin getSession() (#440).
 */
async function unverifiedUserId(): Promise<string | null> {
  // De la cookie, sin supabase.auth.getSession() (#440): ver subFromAuthCookies.
  return subFromAuthCookies((await cookies()).getAll());
}

type ProfileRead = { data: Profile | null; error: { message: string } | null };

const loadSession = cache(async (): Promise<{ signedIn: boolean; session: SessionInfo | null }> => {
  const supabase = await createClient();
  const readProfile = async (id: string): Promise<ProfileRead> => await supabase.from("profiles").select("*").eq("id", id).maybeSingle();
  // La sesión se valida con getAuthClaims (local con claves asimétricas); el perfil adelantado solo se usa si es del
  // mismo usuario que la sesión validada.
  const guess = await unverifiedUserId();
  const [claims, early] = await Promise.all([getAuthClaims(), guess ? readProfile(guess) : Promise.resolve(null)]);
  if (!claims) return { signedIn: false, session: null };

  const { data: found, error } = early && guess === claims.sub ? early : await readProfile(claims.sub);
  if (error) console.error("[auth] error leyendo el perfil", claims.sub, error.message);
  // Creadores y artistas: con el perfil basta (sin más viajes al servidor de Auth). El usuario completo de Auth (getUser)
  // solo hace falta para crear un perfil que falta, para los admins (MFA, «ver como») y para un email de ADMIN_EMAILS
  // que aún no es admin.
  const needsUser = !found || found.role === "admin" || isReservedAdminEmail(claims.email, parseAdminEmails(process.env.ADMIN_EMAILS));
  if (!needsUser && found) return { signedIn: true, session: { userId: claims.sub, email: claims.email, profile: found } };
  const user = await getAuthUser();
  if (!user) return { signedIn: false, session: null };
  let profile: Profile | null = found ?? (error ? null : await createMissingProfile(user));
  if (!profile) return { signedIn: true, session: null };
  profile = await promoteFromAdminEmails(user, profile);

  // Modo "ver como": cookie firmada por este mismo admin (activo, con permiso «Enlaces de acceso» y con la
  // verificación en dos pasos al día). Si le quitan el permiso, la cookie deja de valer en la siguiente petición.
  if (profile.role === "admin" && profile.status === "active" && hasPermission(profile, VIEW_AS_PERMISSION)) {
    const store = await cookies();
    const target = readViewAs(store.get(VIEW_AS_COOKIE)?.value, user.id);
    if (target && (await adminMfaStatus()).ok) {
      const admin = createAdminClient();
      const [{ data: tp }, { data: tu }] = await Promise.all([admin.from("profiles").select("*").eq("id", target).maybeSingle(), admin.rpc("auth_users_by_ids", { p_ids: [target] })]);
      if (tp && tp.role !== "admin") {
        await logViewAsAccess(user.id, tp.id);
        return { signedIn: true, session: { userId: tp.id, email: tu?.[0]?.email ?? "", profile: tp, viewingAs: { adminId: user.id, adminEmail: user.email ?? "" } } };
      }
    }
  }
  return { signedIn: true, session: { userId: user.id, email: user.email ?? "", profile } };
});

/** Permiso de admin que exige el modo «ver como» (abre el panel de otra cuenta, como un enlace de acceso). */
export const VIEW_AS_PERMISSION = "access.links" as const;

/** ¿Esta petición intenta escribir (acción con o sin JavaScript, cualquier envío con cuerpo)? */
async function isWriteAttempt(): Promise<boolean> {
  const h = await headers();
  return isWriteRequest({ nextAction: h.get("next-action"), contentType: h.get("content-type") });
}

/** Cada página vista en modo "ver como" queda en activity_log (sin contar las precargas del router). */
async function logViewAsAccess(adminId: string, targetId: string) {
  const h = await headers();
  if (h.get("next-router-prefetch")) return;
  const path = h.get("x-vz-path") ?? null;
  const action = (await isWriteAttempt()) ? "blocked_action" : "page";
  await logActivity(adminId, "admin.view_as_access", "profile", targetId, { path, kind: action });
}

/** Devuelve el usuario y su perfil, o null si no hay sesión (o no hay perfil). Una vez por petición. */
export async function getSession(): Promise<SessionInfo | null> {
  return (await loadSession()).session;
}

/** Ruta pedida (la pone el proxy en x-vz-path) para volver a ella. */
async function currentPath(fallback = "/app"): Promise<string> {
  const h = await headers();
  return safeNext(h.get("x-vz-path"), fallback);
}

export async function requireSession(): Promise<SessionInfo> {
  const { signedIn, session } = await loadSession();
  if (!signedIn) redirect(`/entrar?next=${encodeURIComponent(await currentPath())}`);
  // Hay usuario pero no perfil (error de la BD): página propia, sin bucles /entrar ↔ /app.
  if (!session) redirect("/app/sin-perfil");
  // En modo vista no se ejecuta nada que escriba: ni acciones con JavaScript (cabecera next-action) ni envíos sin
  // JavaScript (formularios MPA, que llegan como multipart sin esa cabecera) ni ningún otro POST con cuerpo.
  // Se vuelve a la página con un aviso. El proxy corta además los POST sin next-action en /app (también rutas con extensión).
  if (session.viewingAs && (await isWriteAttempt())) {
    const path = await currentPath(homeFor(session.profile.role));
    redirect(`${path}${path.includes("?") ? "&" : "?"}solo-lectura=1`);
  }
  return session;
}

export async function requireRole(role: UserRole): Promise<SessionInfo> {
  const s = await requireSession();
  if (s.profile.status === "suspended" && !s.viewingAs) redirect("/auth/suspendida");
  if (s.profile.role !== role) redirect(homeFor(s.profile.role));
  if (role === "admin") {
    const mfa = await adminMfaStatus();
    if (!mfa.ok) redirect(`/auth/mfa?next=${encodeURIComponent(await currentPath("/app/admin"))}`);
  } else if (!s.viewingAs && (await termsPending(s.profile.terms_version))) {
    redirect(`/app/terminos?next=${encodeURIComponent(await currentPath(homeFor(role)))}`);
  }
  return s;
}

/** Email, proveedor y si tiene contraseña de la cuenta que se está mostrando (la observada en modo vista). */
// Memorizada por petición (por usuario): el layout y la página (Mi cartera, Cuenta) la piden en el mismo render.
const accountAuthFor = cache(async (userId: string, fallbackEmail: string): Promise<{ email: string; provider: string; hasPassword: boolean }> => {
  const { data } = await createAdminClient().rpc("auth_users_by_ids", { p_ids: [userId] });
  const u = data?.[0];
  return { email: u?.email ?? fallbackEmail, provider: u?.provider ?? "email", hasPassword: u?.has_password === true };
});

export async function getAccountAuth(s: SessionInfo): Promise<{ email: string; provider: string; hasPassword: boolean }> {
  return accountAuthFor(s.userId, s.email);
}

/** ¿Se ha identificado el usuario (contraseña, enlace, recuperación, red social…) hace menos de `minutes` minutos? */
export async function authenticatedWithin(minutes: number): Promise<boolean> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  return amrWithin(data?.claims?.amr, minutes);
}

/**
 * Primera pantalla de cada rol, sin saltos: /app/creador solo redirige a Campañas, así que al abrir la app o al entrar
 * se va directo (cada redirección es un viaje más del móvil al servidor; revisión de la app, 11/12/2026). El artista
 * sigue pasando por /app/artista, que decide según tenga organización o no.
 */
export function startFor(role: UserRole): string {
  return role === "creator" ? "/app/creador/campanas" : homeFor(role);
}

export function homeFor(role: UserRole): string {
  switch (role) {
    case "admin":
      return "/app/admin";
    case "artist":
      return "/app/artista";
    default:
      return "/app/creador";
  }
}
