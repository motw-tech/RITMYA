"use client";
import { useEffect, useState } from "react";
import { formatDecimal, formatEur, formatInt, formatPct } from "@/lib/format";
import { estimateCampaign, type PrizeReserve } from "@/lib/site-economics";

/**
 * Calculadora de /precios con el modelo actual: el artista ingresa saldo, Viralizamos descuenta su % de servicio
 * (el de Parámetros, por defecto; cada organización puede tener el suyo) y el resto paga vídeos al precio de cada creador.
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

  return (
    <div className="grid gap-6 md:grid-cols-2">
      <div className="card space-y-6">
        <div>
          <label className="label" htmlFor="budget">
            Presupuesto de la campaña: <strong>{formatEur(budget)}</strong>
          </label>
          <input id="budget" type="range" min={500} max={15000} step={100} value={budget} onChange={(ev) => setBudget(Number(ev.target.value))} className="w-full accent-brand" aria-valuetext={formatEur(budget)} />
          <div className="flex justify-between text-xs text-muted" aria-hidden>
            <span>{formatEur(500)}</span>
            <span>{formatEur(15000)}</span>
          </div>
        </div>
        <div>
          <label className="label" htmlFor="avg">
            Precio medio por vídeo: <strong>{formatEur(avgPrice)}</strong>
          </label>
          <input id="avg" type="range" min={minPriceEur} max={priceMax} step={5} value={avgPrice} onChange={(ev) => setAvgPrice(Number(ev.target.value))} className="w-full accent-brand" aria-valuetext={formatEur(avgPrice)} aria-describedby="avg-help" />
          <p id="avg-help" className="help">
            Cada creador fija su precio a partir de la mediana de sus views (unos {formatEur(cpmEur, cpmEur % 1 ? 2 : 0)} por cada 1.000 views).
          </p>
        </div>
      </div>
      <div className="card">
        <p className="sr-only" role="status">
          {announced}
        </p>
        <table className="w-full text-sm">
          <caption className="sr-only">Estimación de la campaña</caption>
          <tbody className="divide-y divide-border">
            <tr><th scope="row" className="py-2 text-left font-normal text-muted">Servicio Viralizamos ({formatPct(servicePct)})</th><td className="py-2 text-right">{formatEur(e.feeEur)}</td></tr>
            <tr><th scope="row" className="py-2 text-left font-normal text-muted">Saldo para vídeos</th><td className="py-2 text-right">{formatEur(e.balanceEur)}</td></tr>
            {prizes && e.prizeReservedEur > 0 && <tr><th scope="row" className="py-2 text-left font-normal text-muted">Bolsa de premios para el top 3 ({formatPct(prizes.poolPct)})</th><td className="py-2 text-right">{formatEur(e.prizeReservedEur)}</td></tr>}
            <tr><th scope="row" className="py-2 text-left font-semibold">Vídeos estimados</th><td className="py-2 text-right font-semibold">{formatInt(e.videos)}</td></tr>
            <tr><th scope="row" className="py-2 text-left font-semibold">Views estimadas</th><td className="py-2 text-right font-semibold">{formatInt(e.views)}</td></tr>
            <tr><th scope="row" className="py-2 text-left font-semibold">CPM previsto</th><td className="py-2 text-right font-semibold">{e.videos > 0 ? `${formatDecimal(e.cpmEur, 1)} €` : "—"}</td></tr>
          </tbody>
        </table>
        {e.videos === 0 ? (
          <p className="mt-3 text-sm text-danger" role="status">Con este presupuesto no llega para un vídeo a ese precio. Sube el presupuesto o baja el precio medio.</p>
        ) : (
          <p className="help mt-3">Estimación orientativa: las views reales dependen de cada creador y cada vídeo. El % de servicio es el general; las condiciones de tu cuenta pueden ser otras.{prizes && e.prizeReservedEur > 0 ? ` La bolsa de premios se reparte al cerrar la campaña entre los 3 creadores con mejor resultado frente a su media de views (${e.prizesEur.map((x) => formatEur(x)).join(", ")}); lo que no se adjudique vuelve a tu saldo.` : ""}</p>
        )}
      </div>
    </div>
  );
}
