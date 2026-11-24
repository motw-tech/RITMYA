/**
 * Fechas y horas siempre en hora de España (#242): los Server Components se ejecutan en UTC en Vercel y
 * `toLocaleString("es-ES")` sin zona horaria desplaza las horas 1–2 h. Lo usan el panel y los emails.
 */
const TZ = "Europe/Madrid";

const dateTime = new Intl.DateTimeFormat("es-ES", { timeZone: TZ, dateStyle: "short", timeStyle: "short" });
const dateOnly = new Intl.DateTimeFormat("es-ES", { timeZone: TZ, day: "2-digit", month: "2-digit", year: "numeric" });

/** "04/11/26, 18:30" en hora peninsular. */
export function formatDateTimeEs(value: string | Date | null | undefined): string {
  if (!value) return "—";
  return dateTime.format(new Date(value));
}

/** "04/11/2026". Las fechas sin hora ("2026-11-04") se muestran tal cual, sin cambiar de día. */
export function formatDateEs(value: string | Date | null | undefined): string {
  if (!value) return "—";
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [y, m, d] = value.split("-");
    return `${d}/${m}/${y}`;
  }
  return dateOnly.format(new Date(value));
}

const dateTimeSeconds = new Intl.DateTimeFormat("es-ES", { timeZone: TZ, dateStyle: "short", timeStyle: "medium" });

/** "04/11/26, 18:30:12" en hora peninsular (registro de actividad). */
export function formatDateTimeSecondsEs(value: string | Date | null | undefined): string {
  if (!value) return "—";
  return dateTimeSeconds.format(new Date(value));
}

const ymdParts = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" });
const offsetParts = new Intl.DateTimeFormat("en-US", { timeZone: TZ, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" });

/** Día ("2026-07-01") en hora de Madrid de un instante. */
export function madridYmd(value: string | Date): string {
  return ymdParts.format(new Date(value));
}

/** Desfase de Madrid respecto a UTC en minutos en ese instante (+60 en invierno, +120 en verano). */
export function madridOffsetMinutes(at: Date): number {
  const p = Object.fromEntries(offsetParts.formatToParts(at).map((x) => [x.type, x.value]));
  const asUtc = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute), Number(p.second));
  return Math.round((asUtc - Math.floor(at.getTime() / 1000) * 1000) / 60_000);
}

/**
 * Instante UTC (ISO) en el que empieza el día `ymd` en Madrid (00:00 hora peninsular, con su desfase real de
 * invierno o verano). Para filtros por fecha: `>= madridDayStartIso(desde)` y `< madridDayStartIso(hasta + 1 día)`
 * (ver `madridDayEndIso`).
 */
export function madridDayStartIso(ymd: string): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const guess = Date.UTC(y, m - 1, d);
  let t = guess - madridOffsetMinutes(new Date(guess)) * 60_000;
  // Cerca de un cambio de hora el desfase del instante resultante puede ser otro: se recalcula con él.
  const again = madridOffsetMinutes(new Date(t));
  t = guess - again * 60_000;
  return new Date(t).toISOString();
}

/** Instante UTC (ISO) en el que termina el día `ymd` en Madrid (= empieza el siguiente; úsalo con «<»). */
export function madridDayEndIso(ymd: string): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const next = new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
  return madridDayStartIso(next);
}

/** "hace 3 días", "hace 5 h", "hace un momento" (antigüedad de lo pendiente). */
export function ageEs(value: string | Date, now = new Date()): string {
  const ms = now.getTime() - new Date(value).getTime();
  const h = Math.floor(ms / 3600_000);
  if (h < 1) return "hace un momento";
  if (h < 24) return `hace ${h} h`;
  const d = Math.floor(h / 24);
  return d === 1 ? "hace 1 día" : `hace ${d} días`;
}

/** ¿Ocurrió en los últimos `days` días? */
export function withinDays(value: string | Date, days: number, now = new Date()): boolean {
  return now.getTime() - new Date(value).getTime() < days * 86400_000;
}

/** Suma días a una fecha «AAAA-MM-DD» (sin horas ni zona: el fin de una campaña). */
export function addDaysYmd(ymd: string, days: number): string {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}
