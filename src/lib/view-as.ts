"use server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { adminMfaStatus, getAuthUser, homeFor, VIEW_AS_PERMISSION } from "@/lib/auth";
import { hasPermission, permissionError } from "@/lib/admin-permissions";
import { createAdminClient } from "@/lib/supabase/admin";
import { readViewAs, signViewAs, VIEW_AS_COOKIE, viewAsCookieOptions } from "@/lib/view-as-cookie";
import { logActivity } from "@/lib/db";

/**
 * Comprueba que quien llama es admin de verdad (ignora el modo vista), activo y con la verificación en dos pasos al día.
 * Devuelve su id y si tiene el permiso del modo vista («Enlaces de acceso»: abre la cuenta de otra persona).
 */
async function realAdmin(): Promise<{ id: string; canViewAs: boolean } | null> {
  const user = await getAuthUser();
  if (!user) return null;
  const admin = createAdminClient();
  const { data: p } = await admin.from("profiles").select("role, status, admin_permissions").eq("id", user.id).maybeSingle();
  if (p?.role !== "admin" || p.status !== "active") return null;
  if (!(await adminMfaStatus()).ok) return null;
  return { id: user.id, canViewAs: hasPermission(p, VIEW_AS_PERMISSION) };
}

/**
 * Admin → "Ver como": entra en el panel del creador o de la organización en modo solo lectura.
 * No redirige desde la acción: Next pintaría el panel en la misma petición de la acción y, con la cookie ya puesta,
 * requireSession la tomaría por una escritura en modo vista (redirección a ?solo-lectura=1 dentro de otra
 * redirección: la página se quedaba en blanco, «This page couldn't load»). Devuelve la dirección y el navegador
 * navega con una petición normal (ViewAsButton).
 */
export async function startViewAs(formData: FormData): Promise<{ url: string } | { error: string }> {
  const real = await realAdmin();
  if (!real) return { url: "/app" };
  const me = real.id;
  if (!real.canViewAs) return { error: permissionError({ role: "admin", admin_permissions: [] }, VIEW_AS_PERMISSION) ?? "Sin permiso." };
  const p = z.object({ user_id: z.string().uuid() }).safeParse(Object.fromEntries(formData));
  if (!p.success) return { url: "/app/admin" };
  const admin = createAdminClient();
  const { data: target } = await admin.from("profiles").select("id, role").eq("id", p.data.user_id).maybeSingle();
  if (!target || target.role === "admin" || target.id === me) return { url: "/app/admin" };
  // Un creador dado de baja no se abre en «ver como»: su cuenta está cerrada (misma marca que la base de datos).
  if (target.role === "creator") {
    const { data: gone } = await admin.rpc("creator_deleted", { p_creator: target.id });
    if (gone !== false) return { url: `/app/admin/creadores/${target.id}` };
  }
  // Sin rastro no se entra en «ver como» (#345).
  if (!(await logActivity(me, "admin.view_as", "profile", target.id))) return { error: "No se ha podido registrar el acceso «ver como» en la actividad. Inténtalo de nuevo." };
  const store = await cookies();
  store.set(VIEW_AS_COOKIE, signViewAs(me, target.id), viewAsCookieOptions);
  return { url: homeFor(target.role) };
}

/**
 * Borra la cookie del modo vista (si la hay) y registra el fin. Devuelve true si el admin estaba en modo vista.
 * La usa también "Cerrar sesión": en modo vista, cerrar sesión solo sale del modo vista.
 */
export async function endViewAs(): Promise<boolean> {
  const store = await cookies();
  const raw = store.get(VIEW_AS_COOKIE)?.value;
  if (!raw) return false;
  store.delete(VIEW_AS_COOKIE);
  const user = await getAuthUser();
  const target = user ? readViewAs(raw, user.id) : null;
  if (user && target) {
    await logActivity(user.id, "admin.view_as_stop", "profile", target);
    return true;
  }
  return false;
}

/** Sale del modo vista y vuelve al admin. */
export async function stopViewAs() {
  await endViewAs();
  redirect("/app/admin");
}
