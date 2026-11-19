import "server-only";
import { cookies } from "next/headers";
import { createAdminClient } from "@/lib/supabase/admin";
import { reportError } from "@/lib/db";

/** Token de APNs de este iPhone (lo pone registerPushDevice) para dejar de mandarle push al cerrar sesión. */
export const PUSH_COOKIE = "vz_push";
export const PUSH_COOKIE_MAX_AGE = 60 * 60 * 24 * 400;

/**
 * Al cerrar sesión: este iPhone deja de recibir los push de la cuenta (`everywhere`: todos los de la cuenta, como
 * «Cerrar sesión en todos los dispositivos»). Al volver a entrar, la app guarda otra vez el token. Nunca lanza.
 */
export async function forgetPushDevices(userId: string | null, opts: { everywhere?: boolean } = {}): Promise<void> {
  try {
    const jar = await cookies();
    const token = jar.get(PUSH_COOKIE)?.value;
    const admin = createAdminClient();
    if (opts.everywhere && userId) {
      const { error } = await admin.from("push_devices").delete().eq("user_id", userId);
      if (error) reportError("push: olvidar dispositivos", error, { userId });
    } else if (token) {
      let q = admin.from("push_devices").delete().eq("token", token);
      if (userId) q = q.eq("user_id", userId);
      const { error } = await q;
      if (error) reportError("push: olvidar dispositivo", error);
    }
    if (token) jar.set(PUSH_COOKIE, "", { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 0 });
  } catch (e) {
    reportError("forgetPushDevices", e);
  }
}
