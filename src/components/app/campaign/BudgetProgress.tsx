import { formatMoney } from "@/lib/pricing";

/**
 * Presupuesto de la campaña para el artista (10/11/2026): sus euros (p. ej. 1.000 €) en una barra que empieza en 0 y se
 * llena a medida que entran creadores y se aprueban sus vídeos, hasta llegar al total. El artista no ve el servicio de
 * Ritmya ni la bolsa de premios: lo usado se enseña en proporción a lo que pagan los vídeos (si se ha gastado la mitad de
 * lo que va a vídeos, la barra está a la mitad: 500 € de 1.000 €).
 */
export function BudgetProgress({ totalCents, forVideosCents, usedCents }: { totalCents: number | null; /** Lo que va a vídeos (en neto, sin servicio ni premios). */ forVideosCents: number; /** Pagado + en curso (en neto). */ usedCents: number }) {
  if (totalCents == null || totalCents <= 0) {
    return (
      <div className="rounded-[var(--radius-card)] border border-border bg-surface p-4">
        <p className="text-xs font-medium text-muted">Presupuesto</p>
        <p className="mt-1 text-xl font-semibold">Sin tope</p>
      </div>
    );
  }
  const ratio = forVideosCents > 0 ? Math.min(1, Math.max(0, usedCents / forVideosCents)) : 0;
  const shownUsed = Math.round(totalCents * ratio);
  const pct = Math.round(ratio * 100);
  return (
    <div className="rounded-[var(--radius-card)] border border-border bg-surface p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <p className="text-xs font-medium text-muted">Presupuesto de la campaña</p>
          <p className="mt-0.5 text-xl font-semibold tabular-nums">
            {formatMoney(shownUsed)} <span className="text-sm font-normal text-muted">de {formatMoney(totalCents)}</span>
          </p>
        </div>
        <p className="text-sm font-semibold tabular-nums">Completada al {pct} %</p>
      </div>
      <div className="mt-3 h-3 overflow-hidden rounded-full bg-foreground/[0.07]" role="img" aria-label={`Presupuesto usado: ${formatMoney(shownUsed)} de ${formatMoney(totalCents)} (${pct} %)`}>
        <div className="h-full rounded-full bg-brand transition-[width] duration-700" style={{ width: `${ratio * 100}%` }} />
      </div>
      <p className="mt-2 text-xs text-muted">Sube a medida que entran creadores y se aprueban sus vídeos. Quedan {formatMoney(totalCents - shownUsed)}.</p>
    </div>
  );
}
