/**
 * Cada cuánto se leen las cifras de un creador (C4 de la auditoría de Joan, 06/12/2026; stats_refresh_days en Admin →
 * Parámetros, 7 por defecto). Antes el creador podía pulsar «Actualizar cifras» 5 veces al día y cada lectura recalcula
 * su precio. Ahora se leen solas cada N días (tarea «cifras») y a mano, como mucho una vez en ese plazo. Sin
 * server-only: lo usan la tarjeta de la cuenta y la acción.
 */

const DAY = 86_400_000;

/**
 * Cuándo se pueden volver a leer a mano unas cifras medidas en `measuredAt` (ISO), o null si ya se puede (sin medir,
 * fecha no válida o plazo cumplido).
 */
export function nextStatsRefresh(measuredAt: string | null | undefined, days: number, now = Date.now()): string | null {
  if (!measuredAt || !(days > 0)) return null;
  const t = new Date(measuredAt).getTime();
  if (!Number.isFinite(t)) return null;
  const next = t + days * DAY;
  return next > now ? new Date(next).toISOString() : null;
}

/**
 * Fecha desde la que cuenta el plazo de la lectura a mano (C4, revisión final): la última lectura a mano de esa red
 * (creator_accounts.manual_read_at, que no se borra al desvincular ni al cambiar de @), sea cual sea el @; y, si es la
 * misma cuenta, también la última medición (la automática incluida), como hasta ahora. Así no se salta el límite
 * desvinculando y volviendo a vincular ni cambiando A→B→A. Null si nunca se ha leído (la primera vinculación se permite).
 */
export function manualReadBase(acc: { manual_read_at?: string | null; measured_at?: string | null } | null | undefined, sameAccount: boolean): string | null {
  if (!acc) return null;
  const dates = [acc.manual_read_at, sameAccount ? acc.measured_at : null].filter((d): d is string => !!d && Number.isFinite(new Date(d).getTime()));
  if (!dates.length) return null;
  return dates.reduce((a, b) => (new Date(a).getTime() >= new Date(b).getTime() ? a : b));
}

/** «cada semana», «cada 10 días», «cada día». */
export function statsEveryText(days: number): string {
  return days === 7 ? "cada semana" : days === 1 ? "cada día" : `cada ${days} días`;
}

/** Fecha límite (ISO) para las cuentas que toca volver a leer solas: medidas antes de esto. */
export function staleStatsBefore(days: number, now = Date.now()): string {
  return new Date(now - Math.max(1, days) * DAY).toISOString();
}
