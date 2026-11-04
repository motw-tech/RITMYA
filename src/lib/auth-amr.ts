/**
 * Lectura de la claim `amr` del JWT de Supabase (métodos con los que se ha identificado la sesión y cuándo).
 * Ojo: un enlace de recuperación queda como `otp`, igual que un enlace mágico; para saber si la sesión viene de
 * «¿Has olvidado tu contraseña?» se usa la marca de recuperación (recovery-sign.ts).
 * Sin dependencias: se prueba con node --test (src/lib/__tests__/auth.test.mjs).
 */
export function amrWithin(amr: unknown, minutes: number, nowSec = Date.now() / 1000): boolean {
  if (!Array.isArray(amr)) return false;
  const since = nowSec - minutes * 60;
  return amr.some((e) => typeof e === "object" && e !== null && typeof (e as { timestamp?: unknown }).timestamp === "number" && (e as { timestamp: number }).timestamp >= since);
}
