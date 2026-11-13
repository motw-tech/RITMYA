/**
 * Piezas puras de los flujos de acceso (sin Next ni Supabase ni imports), para probarlas con `npm run test:auth`.
 */

/** Lo que importa del resultado de verifyOtp para un enlace de cambio de email. */
export interface EmailChangeResult {
  session: unknown;
  user: { email?: string | null; new_email?: string | null } | null;
}

/**
 * ¿Se ha completado el cambio de email? Con la doble confirmación (`double_confirm_changes`), el primero de los dos
 * enlaces responde sin error pero sin sesión; el segundo, con sesión y sin `new_email` pendiente (#333).
 */
export function emailChangeDone(r: EmailChangeResult): boolean {
  return !!r.session && !!r.user && !r.user.new_email;
}

/**
 * Destino tras un enlace de cambio de email: `next` (Mi cuenta, ya pasado por safeNext) con `email=confirmado` o
 * `email=pendiente`, que es lo que lee el aviso de EmailChange.
 */
export function emailChangeNext(safePath: string, done: boolean): string {
  const dest = new URL(safePath, "http://vz.invalid");
  dest.searchParams.set("email", done ? "confirmado" : "pendiente");
  return `${dest.pathname}${dest.search}`;
}

/** Códigos de error de un enlace con `code` (PKCE) abierto en otro navegador o dispositivo. */
export const VERIFIER_ERRORS = new Set(["pkce_code_verifier_not_found", "bad_code_verifier"]);

/**
 * Destino cuando falla la vuelta a /auth/callback. `code` debe ser un código conocido (o "enlace"); `next` ya pasado
 * por safeNext; `signup`: el enlace era el de confirmar el alta.
 * - Recuperación de contraseña: directamente a /recuperar con el aviso, para pedir otro enlace (no a /entrar).
 * - Alta abierta en otro navegador: el email ya queda confirmado (lo confirma GoTrue antes de redirigir), así que se
 *   le dice que entre con su contraseña.
 */
export function callbackFailPath(code: string, next: string, signup = false): string {
  if (next === "/auth/nueva-contrasena" || next.startsWith("/auth/nueva-contrasena?") || next.startsWith("/auth/nueva-contrasena/")) {
    return `/recuperar?error=${encodeURIComponent(code)}`;
  }
  const shown = signup && VERIFIER_ERRORS.has(code) ? "email_confirmado" : code;
  return `/entrar?error=${encodeURIComponent(shown)}&next=${encodeURIComponent(next)}`;
}

/** Destino tras entrar con email: con el destino por defecto (/app), directamente al panel de su rol (un salto menos). */
export function postLoginPath(next: string, home: string | null): string {
  return next === "/app" && home ? home : next;
}
