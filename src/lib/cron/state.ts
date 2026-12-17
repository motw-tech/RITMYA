/**
 * Estado de las tareas programadas (#313), sin dependencias de servidor (lo usan la bandeja del admin, la
 * comprobación del sistema, el aviso diario y los tests).
 */

/** Tareas de vercel.json, en orden de ejecución. `maxGapH`: horas sin ejecutarse para darla por parada (por defecto, CRON_MAX_GAP_H). */
export const CRON_TASKS: { job: string; label: string; maxGapH?: number }[] = [
  { job: "cifras", label: "Cifras de los creadores (cada 7 días)" },
  { job: "publicaciones", label: "Verificación de publicaciones" },
  { job: "views", label: "Medición de views" },
  { job: "limpieza", label: "Limpieza de archivos" },
  { job: "bonus", label: "Bolsa de premios (y bonus por vídeo anteriores)" },
  { job: "conciliacion", label: "Conciliación y pedidos caducados" },
  // Cada hora: caduca contraofertas, saca a quien no entrega y aprueba solos los vídeos. Si se para, se nota en 3 h y no
  // en 26 (L-P6 de la auditoría post-Joan).
  // La lanza pg_cron desde Supabase a y 35 (20261216100000_plazos_cada_hora.sql); vercel.json, una vez al día de respaldo.
  { job: "plazos", label: "Plazos y aprobación automática", maxGapH: 3 },
  { job: "captacion", label: "Captación de creadores" },
];

/** Diarias: si en 26 h no ha habido ninguna ejecución, algo falla (secreto, despliegue o Vercel). */
export const CRON_MAX_GAP_H = 26;

/** Hueco máximo de una tarea (horas sin ejecutarse antes de darla por parada). */
export function cronMaxGapH(job: string): number {
  return CRON_TASKS.find((t) => t.job === job)?.maxGapH ?? CRON_MAX_GAP_H;
}
/** Una ejecución sin cerrar más allá del tiempo máximo de la función (300 s) se cortó. */
const RUNNING_MAX_MIN = 10;

export type CronState = "ok" | "item_errors" | "failed" | "unfinished" | "running" | "late" | "never";

export interface CronRunRow {
  started_at: string;
  finished_at: string | null;
  ok: boolean | null;
  error: string | null;
  summary: unknown;
}

export const CRON_STATE_LABEL: Record<CronState, string> = {
  ok: "Correcta",
  item_errors: "Con errores",
  failed: "Fallida",
  unfinished: "Sin terminar",
  running: "En marcha",
  late: "Sin ejecutar",
  never: "Nunca ejecutada",
};

/** Errores por elemento que la tarea contó en su resumen (p. ej. evaluate_video_bonus que falla en un vídeo). */
export function itemErrors(summary: unknown): number {
  if (!summary || typeof summary !== "object") return 0;
  const s = summary as Record<string, unknown>;
  const n = typeof s.errors === "number" ? s.errors : 0;
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** Diferencias que encontró la conciliación (resumen de la tarea «conciliacion»: `issues`). */
export function reconcileIssues(summary: unknown): number {
  if (!summary || typeof summary !== "object") return 0;
  const n = (summary as Record<string, unknown>).issues;
  return typeof n === "number" && Number.isFinite(n) && n > 0 ? n : 0;
}

/** Estado de una tarea a partir de su última ejecución. */
export function cronState(last: CronRunRow | null, now = Date.now(), maxGapH = CRON_MAX_GAP_H): { state: CronState; detail: string } {
  if (!last) return { state: "never", detail: "No hay ninguna ejecución registrada. Revisa CRON_SECRET y vercel.json." };
  const started = new Date(last.started_at).getTime();
  const ago = (now - started) / 3_600_000;
  if (!last.finished_at) {
    return (now - started) / 60_000 > RUNNING_MAX_MIN
      ? { state: "unfinished", detail: "La última ejecución no terminó (tiempo máximo de la función)." }
      : { state: "running", detail: "Ejecutándose ahora." };
  }
  if (last.ok === false) return { state: "failed", detail: last.error?.slice(0, 300) || "Error sin detalle." };
  if (ago > maxGapH) return { state: "late", detail: `La última ejecución fue hace ${Math.floor(ago)} h.` };
  const errors = itemErrors(last.summary);
  if (errors) return { state: "item_errors", detail: `${errors} elemento(s) con error en la última ejecución.` };
  // Una conciliación con diferencias no es «Correcta»: el detalle está en Dinero → Conciliación.
  const issues = reconcileIssues(last.summary);
  if (issues) return { state: "item_errors", detail: `La conciliación encontró ${issues} diferencia(s): revísalas en Dinero → Conciliación.` };
  return { state: "ok", detail: "" };
}

/** ¿Hay que avisar? (lo que está en marcha no es un problema). */
export const cronProblem = (s: CronState) => s !== "ok" && s !== "running";
