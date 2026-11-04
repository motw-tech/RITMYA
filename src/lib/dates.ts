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
