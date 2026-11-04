"use server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { adminMfaStatus, getAuthUser, homeFor } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { readViewAs, signViewAs, VIEW_AS_COOKIE, viewAsCookieOptions } from "@/lib/view-as-cookie";
import { logActivity } from "@/lib/db";

/** Comprueba que quien llama es admin de verdad (ignora el modo vista) y con la verificación en dos pasos al día. */
async function realAdminId(): Promise<string | null> {
  const user = await getAuthUser();
  if (!user) return null;
  const admin = createAdminClient();
  const { data: p } = await admin.from("profiles").select("role, status").eq("id", user.id).maybeSingle();
  if (p?.role !== "admin" || p.status !== "active") return null;
  if (!(await adminMfaStatus()).ok) return null;
  return user.id;
}

/** Admin → "Ver como": entra en el panel del creador o de la organización en modo solo lectura. */
export async function startViewAs(formData: FormData) {
  const me = await realAdminId();
  if (!me) redirect("/app");
  const p = z.object({ user_id: z.string().uuid() }).safeParse(Object.fromEntries(formData));
  if (!p.success) redirect("/app/admin");
  const admin = createAdminClient();
  const { data: target } = await admin.from("profiles").select("id, role").eq("id", p.data.user_id).maybeSingle();
  if (!target || target.role === "admin" || target.id === me) redirect("/app/admin");
  // Sin rastro no se entra en «ver como» (#345).
  if (!(await logActivity(me, "admin.view_as", "profile", target.id))) throw new Error("No se ha podido registrar el acceso «ver como» en la actividad. Inténtalo de nuevo.");
  const store = await cookies();
  store.set(VIEW_AS_COOKIE, signViewAs(me, target.id), viewAsCookieOptions);
  redirect(homeFor(target.role));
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
