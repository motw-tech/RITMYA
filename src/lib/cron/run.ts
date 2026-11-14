import "server-only";
import { timingSafeEqual } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { reportError, toJson } from "@/lib/db";
import { itemErrors } from "@/lib/cron/state";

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
  try {
    const summary = await fn();
    // Errores por elemento (#313): la tarea termina, pero queda anotado y se avisa al equipo.
    const errors = itemErrors(summary);
    if (run) await admin.from("cron_runs").update({ finished_at: new Date().toISOString(), ok: true, summary: toJson(summary), error: errors ? `${errors} elemento(s) con error` : null }).eq("id", run.id);
    if (errors) await notifyProblems(job);
    return { ok: true, summary };
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    reportError(`cron ${job}`, e);
    if (run) await admin.from("cron_runs").update({ finished_at: new Date().toISOString(), ok: false, error: error.slice(0, 2000) }).eq("id", run.id);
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
  const { error } = await createAdminClient().from("scheduled_notices").insert({ key, details: details ? toJson(details) : null });
  if (error) {
    if (error.code === "23505") return true; // ya reservado: hecho (o en curso) en otra pasada
    reportError("sendOnce: reserva", error, { key });
    return false; // no se ha podido reservar: se intenta en la siguiente pasada
  }
  let done = false;
  try {
    done = await send();
  } catch (e) {
    reportError(`aviso ${key}`, e);
  }
  if (!done) await releaseNotice(key);
  return done;
}
