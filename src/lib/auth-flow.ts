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
