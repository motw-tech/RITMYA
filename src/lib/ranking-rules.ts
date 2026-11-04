/**
 * Reglas puras del ranking trimestral (#117), sin dependencias de servidor (las prueba vitest):
 *  · trimestres cortados a medianoche de Madrid (no con la hora UTC del servidor);
 *  · puntos por views sobre la mediana de la cuenta vinculada del creador (views a 30 días si ya las hay);
 *  · racha: cada 3 vídeos aprobados SEGUIDOS sin incidencias (cambios pedidos, rechazos, avisos o penalizaciones).
 */

const TZ = "Europe/Madrid";

/** Año, mes (0-11) y día en Madrid de un instante. */
export function madridParts(d: Date): { y: number; m: number; day: number } {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(d);
  const get = (t: string) => Number(p.find((x) => x.type === t)?.value);
  return { y: get("year"), m: get("month") - 1, day: get("day") };
}

/** Minutos que Madrid va por delante de UTC en ese instante (60 en invierno, 120 en verano). */
function madridOffsetMinutes(d: Date): number {
  const p = new Intl.DateTimeFormat("en-US", { timeZone: TZ, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(d);
  const get = (t: string) => Number(p.find((x) => x.type === t)?.value);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return Math.round((asUtc - Math.floor(d.getTime() / 1000) * 1000) / 60000);
}

/** Instante UTC de la medianoche de Madrid del día indicado. */
export function madridMidnight(y: number, m: number, day: number): Date {
  const guess = Date.UTC(y, m, day);
  const off = madridOffsetMinutes(new Date(guess - 60 * 60000));
  return new Date(guess - off * 60000);
}

export interface Quarter {
  /** Clave estable: "2026-Q4". */
  key: string;
  label: string;
  start: Date;
  /** Inicio del trimestre siguiente (exclusivo). */
  end: Date;
}

export function madridQuarter(d = new Date()): Quarter {
  const { y, m } = madridParts(d);
  const q = Math.floor(m / 3);
  const start = madridMidnight(y, q * 3, 1);
  const end = q === 3 ? madridMidnight(y + 1, 0, 1) : madridMidnight(y, q * 3 + 3, 1);
  return { key: `${y}-Q${q + 1}`, label: `Q${q + 1} ${y}`, start, end };
}

export function previousQuarter(d = new Date()): Quarter {
  return madridQuarter(new Date(madridQuarter(d).start.getTime() - 60_000));
}

/** Último día del trimestre en Madrid, para mostrar ("31 dic"). */
export function quarterEndLabel(d = new Date()): string {
  const last = new Date(madridQuarter(d).end.getTime() - 60_000);
  return last.toLocaleDateString("es-ES", { day: "numeric", month: "short", timeZone: TZ });
}

/** Puntos por views relativas a TU mediana: 1× = 3 puntos, 2× = 8, 3,5× o más = 15 (tope). Sin mediana de referencia, 0. */
export function viewsPoints(views: number | null | undefined, median: number | null | undefined, max = 15): number {
  if (!views || views <= 0 || !median || median <= 0) return 0;
  return Math.min(max, Math.round(Math.max(0, views / median - 0.5) * 5));
}

export type StreakEvent = { at: string; kind: "approved" | "incident" };

/** Número de rachas completas: cada 3 aprobados seguidos (por fecha) sin una incidencia entre medias. */
export function streakCount(events: StreakEvent[]): number {
  let run = 0;
  let streaks = 0;
  for (const e of [...events].sort((a, b) => a.at.localeCompare(b.at) || (a.kind === "incident" ? -1 : 1))) {
    if (e.kind === "incident") run = 0;
    else if (++run % 3 === 0) streaks++;
  }
  return streaks;
}
