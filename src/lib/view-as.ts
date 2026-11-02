"use server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { homeFor } from "@/lib/auth";

export const VIEW_AS_COOKIE = "vz_view_as";

/** Comprueba que quien llama es admin de verdad (ignora el modo vista). */
async function realAdminId(): Promise<string | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  const admin = createAdminClient();
  const { data: p } = await admin.from("profiles").select("role, status").eq("id", user.id).maybeSingle();
  return p?.role === "admin" && p.status === "active" ? user.id : null;
}

/** Admin → "Ver como": entra en el panel del creador o de la organización en modo solo lectura. */
export async function startViewAs(formData: FormData) {
  const me = await realAdminId();
  if (!me) redirect("/app");
  const p = z.object({ user_id: z.string().uuid() }).safeParse(Object.fromEntries(formData));
  if (!p.success) redirect("/app/admin");
  const admin = createAdminClient();
  const { data: target } = await admin.from("profiles").select("id, role").eq("id", p.data.user_id).maybeSingle();
  if (!target || target.role === "admin") redirect("/app/admin");
  await admin.from("activity_log").insert({ actor_id: me, action: "admin.view_as", object_type: "profile", object_id: target.id, details: null });
  const store = await cookies();
  store.set(VIEW_AS_COOKIE, target.id, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 4 });
  redirect(homeFor(target.role));
}

/** Sale del modo vista y vuelve al admin. */
export async function stopViewAs() {
  const store = await cookies();
  store.delete(VIEW_AS_COOKIE);
  redirect("/app/admin");
}
