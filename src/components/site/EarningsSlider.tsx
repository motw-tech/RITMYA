"use client";
import { useState } from "react";

const eur = (n: number) => new Intl.NumberFormat("es-ES", { maximumFractionDigits: 0 }).format(Math.round(n)) + "€";
const views = (n: number) => (n >= 1_000_000 ? `${(n / 1_000_000).toLocaleString("es-ES", { maximumFractionDigits: 1 })}M` : n >= 1000 ? `${Math.round(n / 1000)}K` : String(n)) + " views";

/** Slider ilustrativo: más views, más cobras. Lineal entre 0 y max_views → max_eur. */
export function EarningsSlider({ creator_name, creator_avatar, max_views, max_eur, start_views }: { creator_name: string; creator_avatar?: string; max_views: number; max_eur: number; start_views: number }) {
  const max = Math.max(1000, max_views);
  const [v, setV] = useState(Math.min(max, Math.max(0, start_views)));
  const earned = (v / max) * max_eur;
  const pct = (v / max) * 100;
  return (
    <div>
      <div className="flex items-center gap-3">
        {creator_avatar ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={creator_avatar} alt="" className="h-14 w-20 rounded-lg object-cover" />
        ) : (
          <div className="h-14 w-20 rounded-lg bg-[linear-gradient(135deg,#ff5a36,#14213d)]" aria-hidden />
        )}
        <span className="text-sm text-muted">{creator_name}</span>
      </div>
      <p className="mt-4 text-2xl font-bold">
        {eur(earned)}
        <span className="text-base font-medium text-muted">/{eur(max_eur)}</span>
      </p>
      <label className="mt-3 block">
        <span className="sr-only">Views estimadas</span>
        <input
          type="range"
          min={0}
          max={max}
          step={Math.max(1, Math.round(max / 200))}
          value={v}
          onChange={(e) => setV(Number(e.target.value))}
          className="vz-range w-full"
          style={{ "--pct": `${pct}%` } as React.CSSProperties}
          aria-valuetext={`${views(v)}, ${eur(earned)}`}
        />
      </label>
      <div className="mt-1.5 flex justify-between text-[11px] text-muted">
        <span>0 views</span>
        <span>{views(max / 2)}</span>
        <span>{views(max)}</span>
      </div>
    </div>
  );
}
