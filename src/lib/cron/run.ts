import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { reportError, toJson } from "@/lib/db";
import { itemErrors } from "@/lib/cron/state";
import { mailDone, sendEmail, type Mail } from "@/lib/email";

/**
 * Tareas programadas (#222): Vercel Cron llama a /api/cron/<tarea> con la cabecera
 * `Authorization: Bearer <CRON_SECRET>`. Cada ejecución queda en la tabla cron_runs (inicio, fin, resumen o error).
 */

/** ¿La petición trae el secreto correcto? Sin CRON_SECRET configurado no se ejecuta nada. */
export function cronAuthorized(authorization: string | null): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret || !authorization) return false;
  const a = Buffer.from(authorization);
  const b = Buffer.from(`Bearer ${secret}`);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Cierra la ejecución en cron_runs y comprueba que se ha guardado (LOG-07 de Codex): un cierre que no se guarda deja la
 * fila abierta y bloquea la tarea hasta la limpieza de 10 minutos, así que se reintenta una vez y, si sigue fallando,
 * la ejecución se da por fallida.
 */
async function closeRun(admin: ReturnType<typeof createAdminClient>, job: string, id: string, row: { ok: boolean; summary?: ReturnType<typeof toJson>; error: string | null }): Promise<boolean> {
  for (let i = 0; i < 2; i++) {
    const { error } = await admin.from("cron_runs").update({ finished_at: new Date().toISOString(), ...row }).eq("id", id);
    if (!error) return true;
    reportError(`cron ${job}: no se ha podido cerrar la ejecución`, error);
  }
  return false;
}

/** Ejecuta una tarea y la registra en cron_runs. */
export async function runJob(job: string, fn: () => Promise<Record<string, unknown>>): Promise<{ ok: boolean; summary?: Record<string, unknown>; error?: string }> {
  const admin = createAdminClient();
  // Ejecuciones anteriores que nunca se cerraron: la plataforma cortó la función por tiempo (#298). Se cierran
  // como fallidas para que se vean en el registro.
  const { data: stale, error: staleError } = await admin
    .from("cron_runs")
    .update({ finished_at: new Date().toISOString(), ok: false, error: "Sin cierre: la ejecución se cortó (tiempo máximo de la función)." })
    .eq("job", job)
    .is("finished_at", null)
    .lt("started_at", new Date(Date.now() - 10 * 60_000).toISOString())
    .select("id");
  if (staleError) reportError(`cron ${job}: ejecuciones sin cerrar`, staleError);
  else if (stale?.length) reportError(`cron ${job}: ${stale.length} ejecución(es) cortadas sin cerrar`, new Error("cron_runs sin finished_at"));
  const { data: run, error: runError } = await admin.from("cron_runs").insert({ job }).select("id").single();
  // Una sola ejecución abierta por tarea (índice cron_runs_one_open_per_job, auditoría 14/11/2026): si ya hay otra en
  // marcha (cron entregado dos veces o lanzado a la vez desde el admin), esta no hace nada.
  if (runError?.code === "23505") return { ok: true, summary: { skipped: "Ya hay una ejecución en marcha de esta tarea." } };
  // Sin la fila no hay bloqueo: con cualquier otro error la tarea no se ejecuta (auditoría 25/11/2026), se reintenta
  // en la siguiente llamada.
  if (runError || !run) {
    reportError(`cron ${job}: no se ha podido abrir la ejecución`, runError ?? new Error("cron_runs sin id"));
    await notifyProblems(job);
    return { ok: false, error: "No se ha podido registrar la ejecución: no se ha lanzado." };
  }
  try {
    const summary = await fn();
    // Errores por elemento (#313): la tarea termina, pero queda anotado y se avisa al equipo.
    const errors = itemErrors(summary);
    const closed = await closeRun(admin, job, run.id, { ok: true, summary: toJson(summary), error: errors ? `${errors} elemento(s) con error` : null });
    if (errors || !closed) await notifyProblems(job);
    if (!closed) return { ok: false, summary, error: "La tarea terminó, pero no se ha podido registrar el cierre." };
    return { ok: true, summary };
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    reportError(`cron ${job}`, e);
    await closeRun(admin, job, run.id, { ok: false, error: error.slice(0, 2000) });
    await notifyProblems(job);
    return { ok: false, error };
  }
}

/** Aviso al equipo de una tarea fallida (una vez al día, ver alertCronProblems). Nunca rompe la tarea. */
async function notifyProblems(job: string) {
  try {
    const { alertCronProblems } = await import("@/lib/cron/status");
    await alertCronProblems();
  } catch (e) {
    reportError(`cron ${job}: aviso de fallo`, e);
  }
}

/**
 * Reserva un aviso para no enviarlo dos veces (clave única en scheduled_notices).
 * Devuelve true si es la primera vez que se pide esa clave.
 */
export async function claimNotice(key: string, details?: Record<string, unknown>): Promise<boolean> {
  const { error } = await createAdminClient().from("scheduled_notices").insert({ key, details: details ? toJson(details) : null });
  if (!error) return true;
  if (error.code !== "23505") reportError("claimNotice", error, { key });
  return false;
}

/** Libera la reserva de un aviso que no ha salido: se vuelve a intentar en la siguiente pasada. */
export async function releaseNotice(key: string): Promise<void> {
  const { error } = await createAdminClient().from("scheduled_notices").delete().eq("key", key);
  if (error) reportError("releaseNotice", error, { key });
}

/**
 * Aviso único con reintento: reserva la clave (claimNotice) y ejecuta `send`. Si `send` devuelve false (el correo
 * falló o no se pudo leer el destinatario) o lanza, libera la reserva para reintentarlo en la siguiente pasada.
 * `send` devuelve true cuando el aviso está hecho: enviado, sin destinatario (no tiene email o la cuenta está
 * anonimizada) o no enviado por falta de RESEND_API_KEY (ver mailDone en src/lib/email.ts).
 * Devuelve false solo si el aviso no ha salido y queda para reintentar; true si está hecho (ahora o en otra pasada).
 * Así se pueden anidar: un aviso con dos partes (creador y equipo) reserva cada una con su clave y la exterior solo
 * se da por hecha cuando lo están las dos (al reintentar, la parte que ya salió no se repite).
 */
export async function sendOnce(key: string, send: () => Promise<boolean>, details?: Record<string, unknown>): Promise<boolean> {
  const admin = createAdminClient();
  // La reserva nace «pending» y se marca hecha al salir el aviso. Si la función se corta entre medias (tiempo máximo),
  // la reserva queda pendiente y, pasados STALE_NOTICE_MIN, otra pasada la retoma (auditoría 25/11/2026): antes el
  // aviso se perdía para siempre.
  const { error } = await admin.from("scheduled_notices").insert({ key, pending: true, details: details ? toJson(details) : null });
  if (error) {
    if (error.code !== "23505") {
      reportError("sendOnce: reserva", error, { key });
      return false; // no se ha podido reservar: se intenta en la siguiente pasada
    }
    const { data: stale, error: e2 } = await admin
      .from("scheduled_notices")
      .update({ sent_at: new Date().toISOString() })
      .eq("key", key)
      .eq("pending", true)
      .lt("sent_at", new Date(Date.now() - STALE_NOTICE_MIN * 60_000).toISOString())
      .select("key");
    if (e2) reportError("sendOnce: retomar reserva", e2, { key });
    if (!stale?.length) return true; // ya reservado: hecho (o en curso) en otra pasada
  }
  let done = false;
  try {
    done = await send();
  } catch (e) {
    reportError(`aviso ${key}`, e);
  }
  if (!done) await releaseNotice(key);
  else {
    const { error: e3 } = await admin.from("scheduled_notices").update({ pending: false }).eq("key", key);
    if (e3) reportError("sendOnce: marcar hecho", e3, { key });
  }
  return done;
}

/** Minutos tras los que una reserva de aviso sin terminar se da por cortada (las funciones duran como mucho 5). */
const STALE_NOTICE_MIN = 15;

/**
 * Un correo a cada destinatario de una lista, cada uno una sola vez (LOG-09 de Codex): antes la lista entera se daba
 * por hecha en cuanto salía uno, y los que fallaban no se reintentaban. Ahora cada destinatario tiene su reserva
 * (`<key>:to:<hash del email>`, sin el email en claro): los que ya lo recibieron no lo vuelven a recibir y los que
 * fallaron se reintentan en la siguiente pasada. Hecho cuando han salido todos.
 */
export async function sendEachOnce(key: string, mails: Mail[]): Promise<boolean> {
  let all = true;
  for (const m of mails) {
    const to = (Array.isArray(m.to) ? m.to.join(",") : m.to).toLowerCase();
    const hash = createHash("sha256").update(to).digest("hex").slice(0, 16);
    if (!(await sendOnce(`${key}:to:${hash}`, async () => mailDone(await sendEmail(m))))) all = false;
  }
  return all;
}
