import "server-only";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Profile, UserRole } from "@/lib/database.types";

export interface SessionInfo {
  userId: string;
  email: string;
  profile: Profile;
  /** Admin viendo el panel de otro usuario (solo lectura). */
  viewingAs?: { adminId: string; adminEmail: string };
}

const VIEW_AS_COOKIE = "vz_view_as";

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

  // Modo "ver como": un admin con la cookie vz_view_as ve el panel de ese usuario.
  if (profile.role === "admin") {
    const store = await cookies();
    const target = store.get(VIEW_AS_COOKIE)?.value;
    if (target && /^[0-9a-f-]{36}$/i.test(target) && target !== user.id) {
      const admin = createAdminClient();
      const [{ data: tp }, { data: tu }] = await Promise.all([admin.from("profiles").select("*").eq("id", target).maybeSingle(), admin.auth.admin.getUserById(target)]);
      if (tp && tp.role !== "admin") {
        return { userId: tp.id, email: tu?.user?.email ?? "", profile: tp, viewingAs: { adminId: user.id, adminEmail: user.email ?? "" } };
      }
    }
  }
  return { userId: user.id, email: user.email ?? "", profile };
}

export async function requireSession(): Promise<SessionInfo> {
  const s = await getSession();
  if (!s) redirect("/entrar");
  return s;
}

export async function requireRole(role: UserRole): Promise<SessionInfo> {
  const s = await requireSession();
  if (s.profile.status === "suspended" && !s.viewingAs) redirect("/app/suspendido");
  if (s.profile.role !== role) redirect(homeFor(s.profile.role));
  if (s.viewingAs) {
    // En modo vista no se ejecuta ninguna acción de servidor: el admin solo mira.
    const h = await headers();
    if (h.get("next-action")) throw new Error("Estás en modo vista (solo lectura). Sal del modo vista para hacer cambios.");
  }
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
