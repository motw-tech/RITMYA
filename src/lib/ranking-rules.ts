/**
 * Reglas puras del ranking (sin dependencias de servidor: se prueban con vitest). Una sola fuente de verdad:
 *  · los componentes por creador los agrega SQL (función creator_ranking: vídeos, entregas a tiempo, puntos por
 *    views, campañas terminadas, avisos, penalizaciones y rachas);
 *  · scoreRow aplica POINTS y RULES describe cada regla con ese mismo cálculo (#124);
 *  · trimestres cortados a medianoche de Madrid (no con la hora UTC del servidor) (#117);
 *  · viewsPoints y streakCount son la referencia en TypeScript de lo que calcula creator_ranking (tests).
 */

export const POINTS = {
  approved_video: 10, // cada vídeo aprobado en el periodo
  on_time: 5, // campaña cuyo primer vídeo ENVIADO llegó dentro del plazo
  campaign_done: 8, // campaña terminada con vídeos aprobados en el periodo
  views_ratio_max: 15, // hasta 15 puntos por vídeo según sus views frente a tu mediana
  warning: -10,
  penalty: -25,
  streak_bonus: 5, // cada 3 vídeos aprobados SEGUIDOS sin incidencias
};

export const RULES: { text: string; points: string; negative?: boolean }[] = [
  { text: "Cada vídeo aprobado", points: `+${POINTS.approved_video}` },
  { text: "Campaña en la que tu primer vídeo enviado llegó dentro del plazo", points: `+${POINTS.on_time}` },
  { text: `Views de cada vídeo (a 30 días si ya se han medido) frente a tu propia mediana de views, no la de otros (la fijada al entrar en la campaña o, si no, la de tu cuenta vinculada): (views ÷ mediana − 0,5) × 5, redondeado, con un máximo de ${POINTS.views_ratio_max}. Igual que tu mediana, 3 puntos; el doble, 8; 3,5 veces o más, ${POINTS.views_ratio_max}. Sin mediana, 0`, points: `hasta +${POINTS.views_ratio_max}` },
  { text: "Campaña terminada en la que tienes vídeos aprobados", points: `+${POINTS.campaign_done}` },
  { text: "Cada 3 vídeos aprobados seguidos sin incidencias (cambios pedidos, rechazos, avisos o penalizaciones)", points: `+${POINTS.streak_bonus}` },
  { text: "Aviso", points: String(POINTS.warning), negative: true },
  { text: "Penalización", points: String(POINTS.penalty), negative: true },
];

export interface RankRow {
  creator_id: string;
  name: string;
  avatar: string | null;
  points: number;
  videos: number;
  on_time: number;
  strikes: number;
  breakdown: Record<string, number>;
}

/** Componentes de un creador tal y como los devuelve creator_ranking. */
export type RankComponents = { creator_id: string; name: string; avatar: string | null; videos: number; on_time: number; views_points: number; campaigns_done: number; warnings: number; penalties: number; streaks: number };

/** Puntos a partir de los componentes de creator_ranking. Pura: misma regla que RULES. */
export function scoreRow(r: RankComponents): RankRow {
  const breakdown: Record<string, number> = {};
  const add = (k: string, p: number) => {
    if (p) breakdown[k] = p;
  };
  add("Vídeos aprobados", r.videos * POINTS.approved_video);
  add("Entregas a tiempo", r.on_time * POINTS.on_time);
  add("Views sobre tu mediana", r.views_points);
  add("Campañas completadas", r.campaigns_done * POINTS.campaign_done);
  add("Racha sin incidencias", r.streaks * POINTS.streak_bonus);
  add("Avisos", r.warnings * POINTS.warning);
  add("Penalizaciones", r.penalties * POINTS.penalty);
  const points = Object.values(breakdown).reduce((a, b) => a + b, 0);
  return { creator_id: r.creator_id, name: r.name, avatar: r.avatar, points, videos: r.videos, on_time: r.on_time, strikes: r.warnings + r.penalties, breakdown };
}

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
  return { key: `${y}-Q${q + 1}`, label: `T${q + 1} ${y}`, start, end };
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
