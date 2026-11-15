import "server-only";
import { cookies } from "next/headers";
import { createClient as createBare } from "@supabase/supabase-js";
import { authenticatedWithin, getAccountAuth, type SessionInfo } from "@/lib/auth";
import { clearLimit, hitLimit, LIMITS, RATE_LIMITED } from "@/lib/rate-limit";

/**
 * Comprueba una contraseña con un cliente aislado (sin cookies) y cierra en el acto la sesión que crea,
 * para no dejar sesiones abiertas. No toca la sesión del navegador.
 */
export async function checkPassword(email: string, password: string): Promise<boolean> {
  const bare = createBare(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  const { data, error } = await bare.auth.signInWithPassword({ email, password });
  if (error || !data.session) return false;
  // scope "local": revoca solo esta sesión de comprobación, no las del usuario.
  await bare.auth.signOut({ scope: "local" });
  return true;
}

/**
 * Reautenticación antes de operaciones delicadas (cambiar contraseña o email, borrar la cuenta).
 * Con contraseña: hay que escribir la actual (con límite de intentos). Sin contraseña (alta con enlace o redes):
 * hay que haber entrado hace menos de 15 minutos. Nunca en modo «ver como». Devuelve un mensaje de error o null si todo está bien.
 */
export async function reauthenticate(s: SessionInfo, password: string | undefined): Promise<string | null> {
  // En modo vista la sesión es la del admin: «haber entrado hace poco» sería la suya, no la de la cuenta observada.
  if (s.viewingAs) return "Estás en modo vista (solo lectura).";
  const acc = await getAccountAuth(s);
  if (acc.hasPassword) {
    if (!password) return "Escribe tu contraseña actual.";
    const key = `reauth:user:${s.userId}`;
    if (!(await hitLimit(key, LIMITS.reauthUser))) return RATE_LIMITED;
    if (!(await checkPassword(acc.email, password))) return "La contraseña actual no es correcta.";
    await clearLimit(key);
    return null;
  }
  if (await authenticatedWithin(15)) return null;
  // Sin contraseña: también en la app (donde no se ofrece el enlace por email), la recuperación sirve para crearla.
  return "Por seguridad: vuelve a entrar y repítelo en los 15 minutos siguientes, o crea tu contraseña con «¿Has olvidado tu contraseña?» en la pantalla de entrar (te mandamos un enlace por email).";
}

/** Borra las cookies de sesión de Supabase (sb-*) del navegador, p. ej. tras borrar la cuenta. */
export async function clearSessionCookies() {
  const store = await cookies();
  for (const c of store.getAll()) if (c.name.startsWith("sb-")) store.delete(c.name);
}
