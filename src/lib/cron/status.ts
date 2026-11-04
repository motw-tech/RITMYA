import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { adminEmails, sendEmail, simpleMail } from "@/lib/email";
import { siteUrl } from "@/lib/env";
import { reportError } from "@/lib/db";
import { claimNotice } from "@/lib/cron/run";
import { CRON_STATE_LABEL, CRON_TASKS, cronProblem, cronState, type CronRunRow, type CronState } from "@/lib/cron/state";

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
      const s = cronState((data as CronRunRow | null) ?? null, now);
      return { job, label, ...s, lastStartedAt: data?.started_at ?? null };
    }),
  );
}

/**
 * Aviso por correo a ADMIN_EMAILS (una vez al día como mucho) si alguna tarea ha fallado, ha tenido errores por
 * elemento, se cortó o lleva más de 26 h sin ejecutarse. Lo llama la conciliación diaria y runJob cuando una falla.
 */
export async function alertCronProblems(opts: { exclude?: string } = {}): Promise<{ problems: number; notified: boolean }> {
  const all = await cronStatus();
  const problems = all.filter((s) => s.job !== opts.exclude && cronProblem(s.state));
  if (!problems.length) return { problems: 0, notified: false };
  const admins = adminEmails();
  const day = new Date().toISOString().slice(0, 10);
  if (!admins.length || !(await claimNotice(`cron-alert:${day}`, { jobs: problems.map((p) => `${p.job}:${p.state}`) }))) return { problems: problems.length, notified: false };
  const lines = problems.map((p) => `«${p.label}» (${p.job}): ${CRON_STATE_LABEL[p.state].toLowerCase()}${p.detail ? ` — ${p.detail}` : ""}`).join("; ");
  for (const to of admins) {
    await sendEmail(simpleMail(to, "Tareas programadas con problemas", `Revisa las tareas programadas: ${lines}. Mientras no se arreglen pueden quedar sin medir views, sin pagar bonus o sin conciliar saldos.`, { label: "Ir a la bandeja", href: `${siteUrl()}/app/admin` }));
  }
  return { problems: problems.length, notified: true };
}
