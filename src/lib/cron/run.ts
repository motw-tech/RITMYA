import "server-only";
import { timingSafeEqual } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { reportError, toJson } from "@/lib/db";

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
  const { data: run } = await admin.from("cron_runs").insert({ job }).select("id").single();
  try {
    const summary = await fn();
    if (run) await admin.from("cron_runs").update({ finished_at: new Date().toISOString(), ok: true, summary: toJson(summary) }).eq("id", run.id);
    return { ok: true, summary };
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    reportError(`cron ${job}`, e);
    if (run) await admin.from("cron_runs").update({ finished_at: new Date().toISOString(), ok: false, error: error.slice(0, 2000) }).eq("id", run.id);
    return { ok: false, error };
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
