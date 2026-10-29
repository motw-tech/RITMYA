"use client";
import { useState } from "react";
import type { Commissions } from "@/lib/config";

const eur = (n: number) => new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR", maximumFractionDigits: 0 }).format(n);
const num = (n: number) => new Intl.NumberFormat("es-ES", { maximumFractionDigits: 0 }).format(n);

export function BudgetCalculator({ commissions, cpmEur }: { commissions: Commissions; cpmEur: number }) {
  const [budget, setBudget] = useState(1500);
  const [avgPrice, setAvgPrice] = useState(80);

  const fee = (budget * commissions.artist_pct) / 100;
  const net = budget - fee;
  const fixed = (net * commissions.fixed_pool_pct) / 100;
  const bonus = (net * commissions.bonus_pool_pct) / 100;
  const creators = Math.max(1, Math.floor(fixed / avgPrice));
  // views esperadas por creador = precio / cpm × 1000 (inversa del precio sugerido)
  const viewsPerCreator = (avgPrice / cpmEur) * 1000;
  const views = creators * viewsPerCreator;
  const cpm = views > 0 ? (budget / views) * 1000 : 0;

  return (
    <div className="grid gap-6 md:grid-cols-2">
      <div className="card space-y-6">
        <div>
          <label className="label" htmlFor="budget">
            Presupuesto de la campaña: <strong>{eur(budget)}</strong>
          </label>
          <input id="budget" type="range" min={500} max={15000} step={100} value={budget} onChange={(e) => setBudget(Number(e.target.value))} className="w-full accent-brand" />
          <div className="flex justify-between text-xs text-muted">
            <span>500 €</span>
            <span>15.000 €</span>
          </div>
        </div>
        <div>
          <label className="label" htmlFor="avg">
            Precio medio por creador: <strong>{eur(avgPrice)}</strong>
          </label>
          <input id="avg" type="range" min={30} max={400} step={5} value={avgPrice} onChange={(e) => setAvgPrice(Number(e.target.value))} className="w-full accent-brand" />
          <p className="help">Los creadores pequeños rondan 30–60 €; los medianos, 80–200 €.</p>
        </div>
      </div>
      <div className="card">
        <table className="w-full text-sm">
          <tbody className="divide-y divide-border">
            <tr><td className="py-2 text-muted">Viralizamos ({commissions.artist_pct} %)</td><td className="py-2 text-right">{eur(fee)}</td></tr>
            <tr><td className="py-2 text-muted">Precios fijos a creadores</td><td className="py-2 text-right">{eur(fixed)}</td></tr>
            <tr><td className="py-2 text-muted">Bolsa de bonus</td><td className="py-2 text-right">{eur(bonus)}</td></tr>
            <tr><td className="py-2 font-semibold">Creadores estimados</td><td className="py-2 text-right font-semibold">{creators}</td></tr>
            <tr><td className="py-2 font-semibold">Views estimadas</td><td className="py-2 text-right font-semibold">{num(views)}</td></tr>
            <tr><td className="py-2 font-semibold">CPM previsto</td><td className="py-2 text-right font-semibold">{cpm.toFixed(1)} €</td></tr>
          </tbody>
        </table>
        <p className="help mt-3">Estimación orientativa a partir de la mediana de views de cada creador. El bonus no usado vuelve a tu saldo.</p>
      </div>
    </div>
  );
}
