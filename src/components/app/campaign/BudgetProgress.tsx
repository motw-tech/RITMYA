import { formatMoney } from "@/lib/pricing";
import type { campaignBar } from "@/lib/economics";

type Bar = NonNullable<ReturnType<typeof campaignBar>>;

const PRIZE_HINT = "Bolsa de premios: esta parte de la campaña premia a los 3 vídeos que más rinden frente a la mediana de views de cada creador.";

/**
 * Presupuesto de una campaña (12/11/2026, docs/precios-y-comisiones.md), igual para el artista y el creador: el total
 * que puso el artista, la bolsa de premios ya «completada» desde el inicio (su % del total, con un aviso al pasar el
 * ratón), lo gastado en vídeos aprobados y, más claro, lo comprometido (aceptados y vídeos en revisión). «Quedan» solo
 * baja al aprobar (auditoría de Joan, 05/12/2026).
 * `bar` sale de campaignBar(); `null` = campaña sin tope.
 * `percentOnly` (creador, 12/11/2026): solo el % completado, sin euros.
 */
export function BudgetProgress({ bar, compact = false, percentOnly = false }: { bar: Bar | null; compact?: boolean; percentOnly?: boolean }) {
  if (!bar) {
    return compact ? null : (
      <div className="rounded-[var(--radius-card)] border border-border bg-surface p-4">
        <p className="text-xs font-medium text-muted">Presupuesto</p>
        <p className="mt-1 text-xl font-semibold">Sin tope</p>
      </div>
    );
  }
  const prizeW = bar.total > 0 ? (bar.prizes / bar.total) * 100 : 0;
  const spentW = bar.total > 0 ? (bar.spent / bar.total) * 100 : 0;
  const committedW = bar.total > 0 ? (bar.committed / bar.total) * 100 : 0;
  // Lo que ocupa la bolsa en el presupuesto del artista (con su % de servicio) y lo que se reparte de verdad.
  const prizeText = bar.prizesNet > 0 && bar.prizesNet !== bar.prizes ? `${formatMoney(bar.prizes)} de bolsa de premios (${formatMoney(bar.prizesNet)} en premios para los creadores)` : `${formatMoney(bar.prizes)} de bolsa de premios`;
  const track = (
    <div className={`${compact ? "mt-1 h-1.5" : "mt-3 h-3"} flex overflow-hidden rounded-full bg-foreground/[0.08]`} role="img" aria-label={percentOnly ? `Campaña completada al ${bar.pct} %${bar.prizes > 0 ? ", con la bolsa de premios desde el inicio" : ""}.` : `Presupuesto: quedan ${formatMoney(bar.left)} de ${formatMoney(bar.total)}${bar.committed > 0 ? `, ${formatMoney(bar.committed)} comprometidos` : ""}${bar.prizes > 0 ? `; la bolsa de premios ocupa ${formatMoney(bar.prizes)}` : ""}.`}>
      {bar.prizes > 0 && <span className="h-full cursor-help bg-brand/45" style={{ width: `${prizeW}%` }} title={PRIZE_HINT} />}
      <span className="h-full bg-brand transition-[width] duration-700" style={{ width: `${Math.max(0, spentW)}%` }} />
      {!percentOnly && bar.committed > 0 && <span className="h-full bg-brand/25 transition-[width] duration-700" style={{ width: `${committedW}%` }} title="Comprometido: perfiles aceptados y vídeos en revisión, aún sin aprobar." />}
      {percentOnly && bar.committed > 0 && <span className="h-full bg-brand transition-[width] duration-700" style={{ width: `${committedW}%` }} />}
    </div>
  );
  if (percentOnly) {
    return (
      <div>
        <div className="flex items-baseline justify-between gap-2 text-xs">
          <span className="text-muted">Campaña completada</span>
          <strong className="text-sm tabular-nums">{bar.pct} %</strong>
        </div>
        {track}
      </div>
    );
  }
  if (compact) {
    return (
      <div>
        <div className="flex items-baseline justify-between gap-2 text-xs">
          <span><strong className="text-sm">{formatMoney(bar.left)}</strong> quedan</span>
          <span className="text-muted">de {formatMoney(bar.total)} · {bar.pct} %</span>
        </div>
        {track}
        {bar.committed > 0 && <p className="mt-1 text-[11px] text-muted">Comprometido {formatMoney(bar.committed)} · libre {formatMoney(bar.free)}</p>}
        {bar.prizes > 0 && <p className="mt-1 text-[11px] text-muted" title={PRIZE_HINT}>Incluye {prizeText}</p>}
      </div>
    );
  }
  return (
    <div className="rounded-[var(--radius-card)] border border-border bg-surface p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <p className="text-xs font-medium text-muted">Presupuesto de la campaña</p>
          <p className="mt-0.5 text-xl font-semibold tabular-nums">
            Quedan {formatMoney(bar.left)} <span className="text-sm font-normal text-muted">de {formatMoney(bar.total)}</span>
          </p>
        </div>
        <p className="text-sm font-semibold tabular-nums">Completada al {bar.pct} %</p>
      </div>
      {track}
      {bar.committed > 0 && <p className="mt-2 text-xs text-muted">Comprometido {formatMoney(bar.committed)} (perfiles aceptados y vídeos en revisión) · libre para aceptar {formatMoney(bar.free)}</p>}
      {bar.prizes > 0 && (
        <p className="mt-2 text-xs text-muted">
          <span className="cursor-help underline decoration-dotted underline-offset-2" title={PRIZE_HINT}>{prizeText}</span> desde el inicio; «Quedan» baja a medida que apruebas vídeos.
        </p>
      )}
    </div>
  );
}
