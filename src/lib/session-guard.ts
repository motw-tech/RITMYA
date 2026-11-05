/**
 * Reglas puras de la sesión (sin Next ni Supabase, para probarlas con Vitest): modo «ver como» y ADMIN_EMAILS.
 */

/**
 * ¿La petición intenta escribir? En modo «ver como» se corta cualquiera que lo parezca.
 * - Acción con JavaScript: lleva la cabecera `next-action`.
 * - Acción sin JavaScript (formulario MPA, multipart con `$ACTION_ID_…`/`$ACTION_REF_…`) o cualquier otro envío:
 *   lleva cuerpo y por tanto `content-type`. Las páginas pedidas con GET (navegación, RSC, precargas) no lo llevan.
 * Desde una página o una acción, `headers()` no da el método: el `content-type` es la señal fiable (es lo mismo que
 * mira Next en getServerActionRequestMetadata para decidir si una petición es una acción).
 */
export function isWriteRequest(h: { nextAction?: string | null; contentType?: string | null; method?: string | null }): boolean {
  if (h.method && h.method.toUpperCase() !== "GET" && h.method.toUpperCase() !== "HEAD") return true;
  if (h.nextAction != null) return true;
  return !!h.contentType && h.contentType.trim() !== "";
}

/** Lista de ADMIN_EMAILS normalizada (minúsculas, sin espacios ni vacíos). */
export function parseAdminEmails(raw: string | undefined | null): string[] {
  return (raw || "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

/** ¿Este email está reservado para administradores (ADMIN_EMAILS)? Nadie puede crear ni recibir un enlace a esa cuenta. */
export function isReservedAdminEmail(email: string | null | undefined, list: string[]): boolean {
  if (!email) return false;
  return list.includes(email.trim().toLowerCase());
}

/** Lo que importa del usuario de Supabase Auth para decidir el ascenso por ADMIN_EMAILS. */
export interface PromotionCandidate {
  email?: string | null;
  email_confirmed_at?: string | null;
  invited_at?: string | null;
  app_metadata?: Record<string, unknown> | null;
}

/**
 * ¿Se asciende esta cuenta a admin por ADMIN_EMAILS? Solo si el email está en la lista y lo confirmó el propio usuario:
 * nunca una cuenta creada o invitada desde el panel (admin u organización: `app_metadata.created_by`, `invited_at`),
 * ni una a la que un admin le puso el email (`app_metadata.email_set_by_admin`), ni una a la que se le revocó.
 */
export function canPromoteFromAdminEmails(user: PromotionCandidate, list: string[]): boolean {
  if (!user.email || !user.email_confirmed_at) return false;
  if (!isReservedAdminEmail(user.email, list)) return false;
  const meta = user.app_metadata ?? {};
  if (meta.admin_revoked === true) return false;
  if (meta.created_by != null || meta.email_set_by_admin === true) return false;
  if (user.invited_at) return false;
  return true;
}
