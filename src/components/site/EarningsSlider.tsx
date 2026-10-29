"use client";
import { useState } from "react";
import type { StepsContent } from "@/lib/config";

const eur = (n: number) => new Intl.NumberFormat("es-ES", { maximumFractionDigits: 0 }).format(Math.round(n)) + " €";
const fmtViews = (n: number) => (n >= 1_000_000 ? `${(n / 1_000_000).toLocaleString("es-ES", { maximumFractionDigits: 1 })}M` : n >= 1000 ? `${Math.round(n / 1000)}K` : String(n));

/**
 * Ilustración interactiva: views medias de los últimos 30 días → precio fijo por vídeo.
 * Misma regla que el onboarding: views/1000 × CPM, redondeado a 5 €, entre mínimo y máximo.
 * El CPM es orientación para fijar el precio; el artista paga el precio, no las views.
 */
export function EarningsSlider({ creator_name, creator_avatar, max_views, start_views, cpm_eur, min_eur, max_eur, note }: StepsContent["earnings"]) {
  const max = Math.max(1000, max_views);
  const [v, setV] = useState(Math.min(max, Math.max(0, start_views)));
  const raw = (v / 1000) * cpm_eur;
  const price = Math.min(max_eur, Math.max(min_eur, Math.round(raw / 5) * 5));
  const pct = (v / max) * 100;
  return (
    <div>
      <div className="flex items-center gap-3">
        {creator_avatar ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={creator_avatar} alt="" className="h-14 w-20 rounded-lg object-cover" />
        ) : (
          <div className="h-14 w-20 rounded-lg bg-[linear-gradient(135deg,var(--brand),var(--foreground))]" aria-hidden />
        )}
        <div className="text-sm leading-tight">
          <p className="font-semibold">{creator_name}</p>
          <p className="text-muted">
            Media de <strong className="text-foreground">{fmtViews(v)}</strong> views por vídeo
          </p>
        </div>
      </div>
      <p className="mt-4 text-xs font-medium uppercase tracking-wide text-muted">Tu precio por vídeo</p>
      <p className="text-3xl font-bold leading-none">{eur(price)}</p>
      <label className="mt-4 block">
        <span className="sr-only">Views medias de tus últimos 30 días</span>
        <input
          type="range"
          min={0}
          max={max}
          step={Math.max(1, Math.round(max / 200))}
          value={v}
          onChange={(e) => setV(Number(e.target.value))}
          className="vz-range w-full"
          style={{ "--pct": `${pct}%` } as React.CSSProperties}
          aria-valuetext={`${fmtViews(v)} views de media, ${eur(price)} por vídeo`}
        />
      </label>
      <div className="mt-1.5 flex justify-between text-[11px] text-muted">
        <span>0 views</span>
        <span>{fmtViews(max / 2)} views</span>
        <span>{fmtViews(max)} views</span>
      </div>
      {note && <p className="mt-3 text-xs text-muted">{note}</p>}
    </div>
  );
}
