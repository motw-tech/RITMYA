import { formatMoney } from "@/lib/pricing";

/**
 * Presupuesto de la campaña para el artista (10/11/2026): sus euros (p. ej. 1.000 €) en una barra que se completa a
 * medida que avanza la campaña. Todo en euros reales, sin inflar: el servicio de Ritmya (lo que se descontó al
 * ingresar), los premios para los creadores (el 5 % del total), lo pagado a creadores, lo que está en curso y lo libre.
 * Suman exactamente el total. El % completado es el de la parte que paga vídeos (la misma cifra que ven los creadores).
 */
export function BudgetProgress({ totalCents, serviceCents = 0, spentCents, pendingCents = 0, prizeCents = 0, pendingVideos = 0 }: { totalCents: number | null; serviceCents?: number; spentCents: number; pendingCents?: number; prizeCents?: number; pendingVideos?: number }) {
  if (totalCents == null || totalCents <= 0) {
    return (
      <div className="rounded-[var(--radius-card)] border border-border bg-surface p-4">
        <p className="text-xs font-medium text-muted">Presupuesto</p>
        <p className="mt-1 text-xl font-semibold">Sin tope</p>
        <p className="mt-0.5 text-[11px] text-muted">Pagado a creadores {formatMoney(spentCents)}</p>
      </div>
    );
  }
  const forVideos = Math.max(0, totalCents - serviceCents - prizeCents);
  const used = spentCents + pendingCents;
  const done = forVideos > 0 ? Math.min(100, Math.round((used / forVideos) * 100)) : 0;
  const freeCents = Math.max(0, forVideos - used);
  const w = (c: number) => `${Math.max(0, Math.min(100, (c / totalCents) * 100))}%`;
  const parts = [
    { key: "service", label: "Servicio de Ritmya", cents: serviceCents, cls: "bg-foreground/35" },
    { key: "prizes", label: "Premios para los creadores", cents: prizeCents, cls: "bg-warn/70" },
    { key: "spent", label: "Pagado a creadores", cents: spentCents, cls: "bg-brand" },
    { key: "pending", label: pendingVideos ? `En curso (${pendingVideos} vídeo${pendingVideos === 1 ? "" : "s"} por aprobar)` : "En curso", cents: pendingCents, cls: "bg-brand/45" },
  ].filter((p) => p.cents > 0);
  return (
    <div className="rounded-[var(--radius-card)] border border-border bg-surface p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <p className="text-xs font-medium text-muted">Presupuesto de la campaña</p>
          <p className="mt-0.5 text-xl font-semibold tabular-nums">{formatMoney(totalCents)}</p>
        </div>
        <p className="text-sm font-semibold tabular-nums">Completada al {done} %</p>
      </div>
      <div className="mt-3 flex h-3 overflow-hidden rounded-full bg-foreground/[0.07]" role="img" aria-label={`Campaña completada al ${done} %. Libre ${formatMoney(freeCents)} de ${formatMoney(totalCents)}`}>
        {parts.map((p) => (
          <div key={p.key} className={`h-full ${p.cls} transition-[width] duration-700`} style={{ width: w(p.cents) }} />
        ))}
      </div>
      <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-xs">
        {parts.map((p) => (
          <li key={p.key} className="flex items-center gap-1.5">
            <span className={`h-2.5 w-2.5 rounded-full ${p.cls}`} aria-hidden="true" />
            <span className="text-muted">{p.label}</span> <strong className="tabular-nums">{formatMoney(p.cents)}</strong>
          </li>
        ))}
        <li className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-foreground/[0.12]" aria-hidden="true" />
          <span className="text-muted">Libre para vídeos</span> <strong className="tabular-nums">{formatMoney(freeCents)}</strong>
        </li>
      </ul>
    </div>
  );
}
