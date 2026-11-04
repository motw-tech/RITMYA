import "server-only";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import type { User } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { readViewAs, VIEW_AS_COOKIE } from "@/lib/view-as-cookie";
import { safeNext } from "@/lib/safe-next";
import { TERMS_VERSION } from "@/lib/terms";
import type { Profile, UserRole } from "@/lib/database.types";

export interface SessionInfo {
  userId: string;
  email: string;
  profile: Profile;
  /** Admin viendo el panel de otro usuario (solo lectura). */
  viewingAs?: { adminId: string; adminEmail: string };
}

/** Usuario de Supabase Auth verificado contra el servidor de Auth. Una sola llamada por petición. */
export const getAuthUser = cache(async (): Promise<User | null> => {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user;
});

const adminEmails = () =>
  (process.env.ADMIN_EMAILS || "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);

/**
 * ADMIN_EMAILS sirve para dar de alta al primer admin (bootstrap). Solo promociona si:
 * el email está confirmado, la cuenta aún no es admin y no se le ha revocado (app_metadata.admin_revoked).
 * Cada promoción queda en activity_log. Cómo revocar un admin: README → "Administradores".
 */
async function promoteFromAdminEmails(user: User, profile: Profile): Promise<Profile> {
  if (profile.role === "admin" || !user.email || !user.email_confirmed_at) return profile;
  if (!adminEmails().includes(user.email.toLowerCase())) return profile;
  if (user.app_metadata?.admin_revoked === true) return profile;
  const admin = createAdminClient();
  const { error } = await admin.from("profiles").update({ role: "admin" }).eq("id", user.id);
  if (error) {
    console.error("[auth] no se pudo promocionar a admin", user.id, error.message);
    return profile;
  }
  await admin.auth.admin.updateUserById(user.id, { app_metadata: { role: "admin" } });
  // La ficha de creador/artista que creó el trigger sobra si nunca se usó.
  await admin.from("creators").delete().eq("user_id", user.id).eq("review_status", "incomplete");
  await admin.from("artists").delete().eq("user_id", user.id);
  await admin.from("activity_log").insert({ actor_id: user.id, action: "auth.admin_promoted", object_type: "profile", object_id: user.id, details: { email: user.email, source: "ADMIN_EMAILS", previous_role: profile.role } });
  return { ...profile, role: "admin" };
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
  const r =
    profile.role === "creator"
      ? await admin.from("creators").upsert({ user_id: user.id, display_name: name }, { onConflict: "user_id", ignoreDuplicates: true })
      : profile.role === "artist"
        ? await admin.from("artists").upsert({ user_id: user.id, artist_name: name ?? "Artista" }, { onConflict: "user_id", ignoreDuplicates: true })
        : { error: null };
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

const loadSession = cache(async (): Promise<{ user: User | null; session: SessionInfo | null }> => {
  const user = await getAuthUser();
  if (!user) return { user: null, session: null };

  const supabase = await createClient();
  const { data: found, error } = await supabase.from("profiles").select("*").eq("id", user.id).maybeSingle();
  if (error) console.error("[auth] error leyendo el perfil", user.id, error.message);
  let profile: Profile | null = found ?? (error ? null : await createMissingProfile(user));
  if (!profile) return { user, session: null };
  profile = await promoteFromAdminEmails(user, profile);

  // Modo "ver como": cookie firmada por este mismo admin (activo, con la verificación en dos pasos al día).
  if (profile.role === "admin" && profile.status === "active") {
    const store = await cookies();
    const target = readViewAs(store.get(VIEW_AS_COOKIE)?.value, user.id);
    if (target && (await adminMfaStatus()).ok) {
      const admin = createAdminClient();
      const [{ data: tp }, { data: tu }] = await Promise.all([admin.from("profiles").select("*").eq("id", target).maybeSingle(), admin.rpc("auth_users_by_ids", { p_ids: [target] })]);
      if (tp && tp.role !== "admin") {
        await logViewAsAccess(user.id, tp.id);
        return { user, session: { userId: tp.id, email: tu?.[0]?.email ?? "", profile: tp, viewingAs: { adminId: user.id, adminEmail: user.email ?? "" } } };
      }
    }
  }
  return { user, session: { userId: user.id, email: user.email ?? "", profile } };
});

/** Cada página vista en modo "ver como" queda en activity_log (sin contar las precargas del router). */
async function logViewAsAccess(adminId: string, targetId: string) {
  const h = await headers();
  if (h.get("next-router-prefetch")) return;
  const path = h.get("x-vz-path") ?? null;
  const action = h.get("next-action") ? "blocked_action" : "page";
  await createAdminClient().from("activity_log").insert({ actor_id: adminId, action: "admin.view_as_access", object_type: "profile", object_id: targetId, details: { path, kind: action } });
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
  const { user, session } = await loadSession();
  if (!user) redirect(`/entrar?next=${encodeURIComponent(await currentPath())}`);
  // Hay usuario pero no perfil (error de la BD): página propia, sin bucles /entrar ↔ /app.
  if (!session) redirect("/app/sin-perfil");
  return session;
}

export async function requireRole(role: UserRole): Promise<SessionInfo> {
  const s = await requireSession();
  if (s.viewingAs) {
    // En modo vista no se ejecuta ninguna acción de servidor: se vuelve a la página con un aviso.
    // (Los envíos sin JavaScript, que no llevan esta cabecera, los corta el proxy.)
    const h = await headers();
    if (h.get("next-action")) {
      const path = await currentPath(homeFor(s.profile.role));
      redirect(`${path}${path.includes("?") ? "&" : "?"}solo-lectura=1`);
    }
  }
  if (s.profile.status === "suspended" && !s.viewingAs) redirect("/auth/suspendida");
  if (s.profile.role !== role) redirect(homeFor(s.profile.role));
  if (role === "admin") {
    const mfa = await adminMfaStatus();
    if (!mfa.ok) redirect(`/auth/mfa?next=${encodeURIComponent(await currentPath("/app/admin"))}`);
  } else if (!s.viewingAs && s.profile.terms_version !== TERMS_VERSION) {
    redirect(`/app/terminos?next=${encodeURIComponent(await currentPath(homeFor(role)))}`);
  }
  return s;
}

/** Email, proveedor y si tiene contraseña de la cuenta que se está mostrando (la observada en modo vista). */
export async function getAccountAuth(s: SessionInfo): Promise<{ email: string; provider: string; hasPassword: boolean }> {
  const { data } = await createAdminClient().rpc("auth_users_by_ids", { p_ids: [s.userId] });
  const u = data?.[0];
  return { email: u?.email ?? s.email, provider: u?.provider ?? "email", hasPassword: u?.has_password === true };
}

/** ¿Se ha identificado el usuario (contraseña, enlace, recuperación, red social…) hace menos de `minutes` minutos? */
export async function authenticatedWithin(minutes: number): Promise<boolean> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const amr = (data?.claims?.amr ?? []) as unknown[];
  const since = Date.now() / 1000 - minutes * 60;
  return amr.some((e) => typeof e === "object" && e !== null && typeof (e as { timestamp?: unknown }).timestamp === "number" && (e as { timestamp: number }).timestamp >= since);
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
