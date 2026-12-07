import Link from "next/link";
import { InboxBlock } from "@/components/app/InboxBlock";
import { cronStatus } from "@/lib/cron/status";
import { CRON_STATE_LABEL, cronProblem } from "@/lib/cron/state";
import { waitingFor } from "@/lib/admin-labels";

/**
 * Bandeja del admin: tareas programadas que han fallado, han tenido errores por elemento, no terminaron o llevan
 * más de 26 h sin ejecutarse (3 h la de plazos) (#313). Si todas van bien no se muestra nada.
 */
export async function CronInbox() {
  const all = await cronStatus();
  const bad = all.filter((s) => cronProblem(s.state));
  if (!bad.length) return null;
  return (
    <InboxBlock title="Tareas programadas con problemas" total={bad.length}>
      <p className="mb-2 text-xs text-muted">Mientras no se arreglen pueden quedar views sin medir, premios sin repartir o saldos sin conciliar. El detalle de cada ejecución está en la tabla cron_runs.</p>
      <ul className="divide-y divide-border">
        {bad.map((s) => (
          <li key={s.job} className="flex flex-wrap items-center gap-2 py-2">
            <span className="min-w-0 flex-1">
              <span className="font-medium">{s.label}</span> <span className="text-muted">· /api/cron/{s.job}{s.lastStartedAt ? ` · última ${waitingFor(s.lastStartedAt)}` : ""}</span>
              {s.detail && <span className="block text-xs text-danger">{s.detail}</span>}
              {s.job === "conciliacion" && (
                <Link href="/app/admin/dinero#conciliacion" className="block text-xs text-muted hover:text-foreground hover:underline">
                  Ver la conciliación →
                </Link>
              )}
            </span>
            <span className={`badge ${s.state === "item_errors" || s.state === "late" ? "bg-warn/15 text-warn" : "bg-danger/15 text-danger"}`}>{CRON_STATE_LABEL[s.state]}</span>
          </li>
        ))}
      </ul>
    </InboxBlock>
  );
}
