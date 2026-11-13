/**
 * Términos de los creadores nuevos dentro del asistente de alta (paso 1) en vez de en /app/terminos: quien se da de
 * alta con Apple, Google o Discord aún no los ha aceptado. Vale mientras el asistente se abra en el paso 1 (perfil sin
 * enviar y sin pasar del primer paso, o sin ficha todavía: la crea el asistente). Con el paso 1 ya guardado, los
 * términos pendientes (p. ej. por una versión nueva) se piden en /app/terminos como siempre.
 *
 * La misma regla decide en /app/terminos (manda al asistente) y en el asistente (no manda a /app/terminos): sin bucles.
 */
export function termsInOnboarding(creator: { review_status: string; onboarding_step: number } | null): boolean {
  if (!creator) return true;
  return creator.review_status === "incomplete" && creator.onboarding_step <= 1;
}
