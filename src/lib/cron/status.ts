import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { adminRecipients, sendEmails, simpleMail } from "@/lib/email";
import { siteUrl } from "@/lib/env";
import { reportError } from "@/lib/db";
import { claimNotice, releaseNotice } from "@/lib/cron/run";
import { CRON_STATE_LABEL, CRON_TASKS, cronMaxGapH, cronProblem, cronState, type CronRunRow, type CronState } from "@/lib/cron/state";

export interface CronJobStatus {
  job: string;
  label: string;
  state: CronState;
  detail: string;
  lastStartedAt: string | null;
}

/** Última ejecución de cada tarea programada con su estado (#313). */
export async function cronStatus(now = Date.now()): Promise<CronJobStatus[]> {
  const admin = createAdminClient();
  return Promise.all(
    CRON_TASKS.map(async ({ job, label }) => {
      const { data, error } = await admin.from("cron_runs").select("started_at, finished_at, ok, error, summary").eq("job", job).order("started_at", { ascending: false }).limit(1).maybeSingle();
      if (error) {
        reportError(`cronStatus ${job}`, error);
        return { job, label, state: "failed" as const, detail: "No se ha podido leer el registro de ejecuciones.", lastStartedAt: null };
      }
      const s = cronState((data as CronRunRow | null) ?? null, now, cronMaxGapH(job));
      return { job, label, ...s, lastStartedAt: data?.started_at ?? null };
    }),
  );
}

/**
 * Aviso por correo a ADMIN_EMAILS (una vez al día como mucho) si alguna tarea ha fallado, ha tenido errores por
 * elemento, se cortó o lleva demasiado sin ejecutarse (26 h; «plazos», 3 h). Lo llama la conciliación diaria y runJob cuando una falla.
 */
export async function alertCronProblems(opts: { exclude?: string } = {}): Promise<{ problems: number; notified: boolean }> {
  const all = await cronStatus();
  const problems = all.filter((s) => s.job !== opts.exclude && cronProblem(s.state));
  if (!problems.length) return { problems: 0, notified: false };
  const admins = await adminRecipients();
  if (!admins.length) return { problems: problems.length, notified: false };
  // Una reserva por día, tarea y estado: si más tarde falla otra tarea (o la misma de otra forma), también se avisa.
  const day = new Date().toISOString().slice(0, 10);
  const keys = problems.map((p) => cronAlertKey(day, p.job, p.state));
  const claimed: string[] = [];
  for (const k of keys) if (await claimNotice(k)) claimed.push(k);
  if (!claimed.length) return { problems: problems.length, notified: false };
  const lines = problems.map((p) => `«${p.label}» (${p.job}): ${CRON_STATE_LABEL[p.state].toLowerCase()}${p.detail ? ` — ${p.detail}` : ""}`).join("; ");
  const r = await sendEmails(admins.map((to) => simpleMail(to, "Tareas programadas con problemas", `Revisa las tareas programadas: ${lines}. Mientras no se arreglen pueden quedar sin medir views, sin pagar bonus o sin conciliar saldos.`, { label: "Ir a la bandeja", href: `${siteUrl()}/app/admin` })));
  // Si no ha salido ninguno, se liberan las reservas para avisar en la siguiente pasada (como sendOnce).
  const done = r.sent > 0 || r.skipped === r.total;
  if (!done) for (const k of claimed) await releaseNotice(k);
  return { problems: problems.length, notified: done };
}

/** Clave del aviso de tareas con problemas: día + tarea + estado (#313). */
export const cronAlertKey = (day: string, job: string, state: CronState) => `cron-alert:${day}:${job}:${state}`;
