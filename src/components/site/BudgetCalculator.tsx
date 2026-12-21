"use client";
import { useEffect, useState } from "react";
import { formatDecimal, formatEur, formatInt } from "@/lib/format";
import { estimateCampaign, type PrizeReserve } from "@/lib/site-economics";

/**
 * Calculadora de /precios: la estimación descuenta el % de servicio general (Parámetros) y la bolsa de premios, pero
 * no los muestra: el artista ve su presupuesto, con el servicio dentro (reunión del 07/11/2026).
 * Accesibilidad (#363): la tabla no es una región viva; el lector de pantalla oye solo una frase de resumen, un
 * momento después de dejar de mover el deslizador.
 */
export function BudgetCalculator({ servicePct, cpmEur, minPriceEur, maxPriceEur, prizes }: { servicePct: number; cpmEur: number; minPriceEur: number; maxPriceEur: number; prizes?: PrizeReserve }) {
  const [budget, setBudget] = useState(1500);
  const [avgPrice, setAvgPrice] = useState(Math.min(Math.max(80, minPriceEur), maxPriceEur));
  const e = estimateCampaign(budget, servicePct, avgPrice, cpmEur, prizes);
  const priceMax = Math.max(minPriceEur + 5, Math.min(maxPriceEur, 1000));
  const summary = e.videos > 0 ? `≈ ${formatInt(e.videos)} ${e.videos === 1 ? "vídeo" : "vídeos"} y ${formatInt(e.views)} views` : "";
  // Empieza con el resumen inicial: el contenido presente al cargar no se anuncia, solo los cambios.
  const [announced, setAnnounced] = useState(summary);
  useEffect(() => {
    const t = setTimeout(() => setAnnounced(summary), 700);
    return () => clearTimeout(t);
  }, [summary]);

  const pct = (v: number, min: number, max: number) => `${((v - min) / Math.max(max - min, 1)) * 100}%`;
  return (
    <div className="grid gap-4 lg:grid-cols-12">
      <div className="r-card space-y-10 p-5 lg:col-span-6 sm:p-9">
        <div>
          <label className="flex items-baseline justify-between gap-4" htmlFor="budget">
            <span className="r-mono text-[11px] text-muted">Presupuesto de la campaña</span>
            <span className="font-display text-4xl font-semibold tracking-tight">{formatEur(budget)}</span>
          </label>
          <input id="budget" type="range" min={500} max={15000} step={100} value={budget} onChange={(ev) => setBudget(Number(ev.target.value))} className="vz-range mt-5 w-full" style={{ "--pct": pct(budget, 500, 15000) } as React.CSSProperties} aria-valuetext={formatEur(budget)} />
          <div className="r-mono mt-2 flex justify-between text-[10px] text-muted" aria-hidden>
            <span>{formatEur(500)}</span>
            <span>{formatEur(15000)}</span>
          </div>
        </div>
        <div>
          <label className="flex items-baseline justify-between gap-4" htmlFor="avg">
            <span className="r-mono text-[11px] text-muted">Precio medio por vídeo</span>
            <span className="font-display text-4xl font-semibold tracking-tight">{formatEur(avgPrice)}</span>
          </label>
          <input id="avg" type="range" min={minPriceEur} max={priceMax} step={5} value={avgPrice} onChange={(ev) => setAvgPrice(Number(ev.target.value))} className="vz-range mt-5 w-full" style={{ "--pct": pct(avgPrice, minPriceEur, priceMax) } as React.CSSProperties} aria-valuetext={formatEur(avgPrice)} aria-describedby="avg-help" />
          <p id="avg-help" className="mt-3 text-sm text-muted">
            El precio de cada influencer va según la mediana de sus views: de media, en torno a {formatEur(cpmEur / (1 - Math.min(Math.max(servicePct, 0), 90) / 100), 2)} por cada 1.000 views, todo incluido.
          </p>
        </div>
      </div>
      <div className="r-card relative overflow-hidden p-5 lg:col-span-6 sm:p-9">
        <div aria-hidden className="absolute inset-0 bg-[radial-gradient(ellipse_80%_70%_at_100%_0%,color-mix(in_srgb,var(--brand)_14%,transparent),transparent_70%)]" />
        <p className="sr-only" role="status">
          {announced}
        </p>
        <table className="relative w-full">
          <caption className="sr-only">Estimación de la campaña</caption>
          <tbody>
            {[
              ["Presupuesto, todo incluido", formatEur(budget), false],
              ...(prizes && e.prizeReservedEur > 0 ? [["Premios para los 3 mejores vídeos", formatEur(e.prizeReservedEur), false] as const] : []),
              ["Vídeos estimados", formatInt(e.videos), true],
              ["Views estimadas", formatInt(e.views), true],
              ["CPM previsto", e.videos > 0 ? `${formatDecimal(e.cpmEur, 1)} €` : "—", false],
            ].map(([k, v, big]) => (
              <tr key={String(k)} className="border-b border-[var(--rule)] last:border-0">
                <th scope="row" className="r-mono py-4 text-left text-[11px] font-normal text-muted">{k}</th>
                <td className={`font-display py-4 text-right tracking-tight ${big ? "text-3xl font-semibold text-foreground sm:text-4xl" : "text-xl"}`}>{v}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {e.videos === 0 ? (
          <p className="relative mt-4 text-sm text-danger" role="status">Con este presupuesto no llega para un vídeo a ese precio. Sube el presupuesto o baja el precio medio.</p>
        ) : (
          <p className="relative mt-4 text-sm text-muted">Estimación orientativa: las views reales dependen de cada influencer y cada vídeo.{prizes && e.prizeReservedEur > 0 ? ` Los premios se reparten al cerrar la campaña entre los 3 vídeos con mejor resultado frente a la media de su influencer (${e.prizesEur.map((x) => formatEur(x)).join(", ")}); lo que no se adjudique vuelve a tu saldo.` : ""}</p>
        )}
      </div>
    </div>
  );
}
