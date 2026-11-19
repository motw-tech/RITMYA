"use server";
import { cookies, headers } from "next/headers";
import { z } from "zod";
import { getSession } from "@/lib/auth";
import { appBuild } from "@/lib/app-client";
import { createAdminClient } from "@/lib/supabase/admin";
import { reportError } from "@/lib/db";
import { PUSH_COOKIE, PUSH_COOKIE_MAX_AGE } from "@/lib/push/cookie";

const Token = z.string().trim().toLowerCase().regex(/^[0-9a-f]{32,200}$/);

/**
 * Guarda el token de APNs del iPhone para quien tiene la sesión abierta en la app (PushRegistration). Si el token era
 * de otra cuenta (otra persona entró en ese iPhone), pasa a esta. Se recuerda en una cookie para olvidarlo al cerrar
 * sesión. No hace nada en el modo «ver como» ni fuera de la app.
 */
export async function registerPushDevice(token: string): Promise<{ ok: boolean }> {
  const t = Token.safeParse(token);
  if (!t.success) return { ok: false };
  const build = appBuild((await headers()).get("user-agent") ?? "");
  if (build === null) return { ok: false };
  const s = await getSession();
  if (!s || s.viewingAs) return { ok: false };
  const admin = createAdminClient();
  const { data: prev } = await admin.from("push_devices").select("user_id").eq("token", t.data).maybeSingle();
  const { error } = await admin.from("push_devices").upsert(
    // Si cambia de cuenta, el entorno se vuelve a averiguar con el primer envío (no depende de la cuenta, pero así no
    // se arrastra nada de la anterior).
    { token: t.data, user_id: s.userId, app_build: build, last_seen_at: new Date().toISOString(), ...(prev && prev.user_id !== s.userId ? { environment: null } : {}) },
    { onConflict: "token" },
  );
  if (error) {
    reportError("push: guardar token", error, { userId: s.userId });
    return { ok: false };
  }
  (await cookies()).set(PUSH_COOKIE, t.data, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: PUSH_COOKIE_MAX_AGE });
  return { ok: true };
}
