import "server-only";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Profile, UserRole } from "@/lib/database.types";

export interface SessionInfo {
  userId: string;
  email: string;
  profile: Profile;
}

/** Devuelve el usuario y su perfil, o null si no hay sesión. Promociona a admin a los emails de ADMIN_EMAILS. */
export async function getSession(): Promise<SessionInfo | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  let { data: profile } = await supabase.from("profiles").select("*").eq("id", user.id).maybeSingle();

  const adminEmails = (process.env.ADMIN_EMAILS || "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);

  if (profile && user.email && adminEmails.includes(user.email.toLowerCase()) && profile.role !== "admin") {
    const admin = createAdminClient();
    await admin.from("profiles").update({ role: "admin" }).eq("id", user.id);
    profile = { ...profile, role: "admin" };
  }

  if (!profile) {
    // El trigger aún no ha creado el perfil (muy raro): lo creamos.
    const admin = createAdminClient();
    const role: UserRole = (user.user_metadata?.role as UserRole) || "creator";
    await admin.from("profiles").insert({ id: user.id, role, full_name: user.user_metadata?.full_name ?? null });
    if (role === "creator") await admin.from("creators").insert({ user_id: user.id });
    if (role === "artist") await admin.from("artists").insert({ user_id: user.id });
    const res = await supabase.from("profiles").select("*").eq("id", user.id).single();
    profile = res.data;
  }

  if (!profile) return null;
  return { userId: user.id, email: user.email ?? "", profile };
}

export async function requireSession(): Promise<SessionInfo> {
  const s = await getSession();
  if (!s) redirect("/entrar");
  return s;
}

export async function requireRole(role: UserRole): Promise<SessionInfo> {
  const s = await requireSession();
  if (s.profile.status === "suspended") redirect("/app/suspendido");
  if (s.profile.role !== role) redirect(homeFor(s.profile.role));
  return s;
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
