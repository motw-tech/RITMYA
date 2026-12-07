import { formatDateTimeEs } from "@/lib/dates";
import { INCIDENT_STATUS, type Incident } from "@/lib/incidents";

/**
 * «Tus incidencias» en Ayuda (C14 de la auditoría de Joan): lo que ha abierto, en qué estado está y lo que le ha
 * respondido Ritmya. Las abiertas o con respuesta, desplegadas; las cerradas, plegadas.
 */
export function MyIncidents({ incidents }: { incidents: Incident[] }) {
  if (!incidents.length) return null;
  return (
    <section className="vz-app-card p-4 md:p-5" aria-labelledby="mis-incidencias">
      <h2 id="mis-incidencias" className="text-[17px] font-extrabold tracking-tight">Tus incidencias</h2>
      <ul className="mt-3 divide-y divide-border">
        {incidents.map((m) => {
          const st = INCIDENT_STATUS[m.status];
          return (
            <li key={m.id}>
              <details className="group py-3" open={m.status !== "closed" && m.replies.length > 0}>
                <summary className="flex cursor-pointer items-start justify-between gap-3">
                  <span className="min-w-0">
                    <span className="block text-sm font-bold">{m.topic}</span>
                    <span className="block text-xs text-muted">{formatDateTimeEs(m.created_at)}{m.replies.length ? ` · ${m.replies.length === 1 ? "1 respuesta" : `${m.replies.length} respuestas`}` : ""}</span>
                  </span>
                  <span className={`vz-app-tag ${st.tone === "neutral" ? "" : `vz-app-tag-${st.tone}`} shrink-0`}>{st.label}</span>
                </summary>
                <p className="mt-2 whitespace-pre-wrap break-words text-sm text-muted">{m.message}</p>
                {m.replies.map((r, i) => (
                  <div key={i} className="mt-2 rounded-xl border border-border bg-[var(--segment)] px-3 py-2 text-sm">
                    <p className="text-xs font-semibold text-brand-ink">Ritmya · {formatDateTimeEs(r.created_at)}</p>
                    <p className="mt-1 whitespace-pre-wrap break-words">{r.body}</p>
                  </div>
                ))}
                {m.status === "open" && !m.replies.length && <p className="mt-2 text-xs text-muted">Te respondemos aquí y por email en menos de 24 h laborables.</p>}
              </details>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
