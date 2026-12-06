"use server";
import { cookies, headers } from "next/headers";
import { z } from "zod";
import { getSession } from "@/lib/auth";
import { appBuild, appPlatform } from "@/lib/app-client";
import { createAdminClient } from "@/lib/supabase/admin";
import { reportError } from "@/lib/db";
import { PUSH_COOKIE, PUSH_COOKIE_MAX_AGE } from "@/lib/push/cookie";

/** iOS: token de APNs (hexadecimal). Android: token de registro de FCM (sin cambiar mayúsculas). */
const IosToken = z.string().trim().toLowerCase().regex(/^[0-9a-f]{32,200}$/);
const AndroidToken = z.string().trim().regex(/^[A-Za-z0-9_:-]{100,4096}$/);

/**
 * Guarda el token push del móvil (APNs en iPhone, FCM en Android; el sistema sale del user agent) para quien tiene la
 * sesión abierta en la app (PushRegistration). Si el token era de otra cuenta (otra persona entró en ese móvil), pasa
 * a esta. Se recuerda en una cookie para olvidarlo al cerrar
 * sesión. No hace nada en el modo «ver como» ni fuera de la app.
 */
export async function registerPushDevice(token: string): Promise<{ ok: boolean }> {
  const ua = (await headers()).get("user-agent") ?? "";
  const build = appBuild(ua);
  const platform = appPlatform(ua);
  if (build === null || platform === null) return { ok: false };
  const t = (platform === "android" ? AndroidToken : IosToken).safeParse(token);
  if (!t.success) return { ok: false };
  const s = await getSession();
  if (!s || s.viewingAs) return { ok: false };
  const admin = createAdminClient();
  const { data: prev } = await admin.from("push_devices").select("user_id").eq("token", t.data).maybeSingle();
  const { error } = await admin.from("push_devices").upsert(
    // Si cambia de cuenta, el entorno se vuelve a averiguar con el primer envío (no depende de la cuenta, pero así no
    // se arrastra nada de la anterior).
    { token: t.data, user_id: s.userId, platform, app_build: build, last_seen_at: new Date().toISOString(), ...(prev && prev.user_id !== s.userId ? { environment: null } : {}) },
    { onConflict: "token" },
  );
  if (error) {
    reportError("push: guardar token", error, { userId: s.userId });
    return { ok: false };
  }
  (await cookies()).set(PUSH_COOKIE, t.data, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: PUSH_COOKIE_MAX_AGE });
  return { ok: true };
}
