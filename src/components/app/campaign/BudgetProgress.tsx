import { formatMoney } from "@/lib/pricing";

/**
 * Presupuesto de la campaña para el artista (10/11/2026): una barra que se llena a medida que se completa la campaña.
 * Tramos: pagado a creadores, aprobado pendiente de pago, reservado para premios y libre. Importes ya en lo que ve el
 * artista (en bruto, con su servicio dentro).
 */
export function BudgetProgress({ totalCents, spentCents, pendingCents = 0, prizeCents = 0, prizeShownCents, pendingVideos = 0 }: { totalCents: number | null; spentCents: number; pendingCents?: number; prizeCents?: number; /** Lo que reciben los creadores en premios (el 5 % del total), si difiere de lo que ocupa en la barra. */ prizeShownCents?: number; pendingVideos?: number }) {
  if (totalCents == null || totalCents <= 0) {
    return (
      <div className="rounded-[var(--radius-card)] border border-border bg-surface p-4">
        <p className="text-xs font-medium text-muted">Presupuesto</p>
        <p className="mt-1 text-xl font-semibold">Sin tope</p>
        <p className="mt-0.5 text-[11px] text-muted">Gastado {formatMoney(spentCents)}</p>
      </div>
    );
  }
  const pct = (c: number) => Math.max(0, Math.min(100, (c / totalCents) * 100));
  const spent = pct(spentCents);
  const pending = Math.min(100 - spent, pct(pendingCents));
  const prizes = Math.min(100 - spent - pending, pct(prizeCents));
  const freeCents = Math.max(0, totalCents - spentCents - pendingCents - prizeCents);
  const done = Math.round(spent + pending);
  const parts = [
    { key: "spent", label: "Pagado a creadores", cents: spentCents, width: spent, cls: "bg-brand" },
    { key: "pending", label: pendingVideos ? `En curso (${pendingVideos} vídeo${pendingVideos === 1 ? "" : "s"} por aprobar)` : "En curso", cents: pendingCents, width: pending, cls: "bg-brand/45" },
    { key: "prizes", label: "Premios para los creadores", cents: prizeCents, width: prizes, cls: "bg-warn/70" },
  ].filter((p) => p.cents > 0);
  const shown = (p: { key: string; cents: number }) => (p.key === "prizes" && prizeShownCents != null ? prizeShownCents : p.cents);
  return (
    <div className="rounded-[var(--radius-card)] border border-border bg-surface p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <p className="text-xs font-medium text-muted">Presupuesto de la campaña</p>
          <p className="mt-0.5 text-xl font-semibold tabular-nums">
            {formatMoney(spentCents + pendingCents)} <span className="text-sm font-normal text-muted">de {formatMoney(totalCents)}</span>
          </p>
        </div>
        <p className="text-sm font-semibold tabular-nums">{done} % <span className="font-normal text-muted">usado</span></p>
      </div>
      <div className="mt-3 flex h-3 overflow-hidden rounded-full bg-foreground/[0.07]" role="img" aria-label={`Presupuesto usado al ${done} %: ${formatMoney(spentCents + pendingCents)} de ${formatMoney(totalCents)}`}>
        {parts.map((p) => (
          <div key={p.key} className={`h-full ${p.cls} transition-[width] duration-700`} style={{ width: `${p.width}%` }} />
        ))}
      </div>
      <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-xs">
        {parts.map((p) => (
          <li key={p.key} className="flex items-center gap-1.5">
            <span className={`h-2.5 w-2.5 rounded-full ${p.cls}`} aria-hidden="true" />
            <span className="text-muted">{p.label}</span> <strong className="tabular-nums">{formatMoney(shown(p))}</strong>
          </li>
        ))}
        <li className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-foreground/[0.12]" aria-hidden="true" />
          <span className="text-muted">Libre</span> <strong className="tabular-nums">{formatMoney(freeCents)}</strong>
        </li>
      </ul>
    </div>
  );
}
