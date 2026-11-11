"use client";
import Image from "next/image";
import { useState } from "react";
import type { StepsContent } from "@/lib/site-content";
import type { PricingParams } from "@/lib/pricing";
import { formatCompact, formatEur } from "@/lib/format";
import { suggestedPriceEur } from "@/lib/site-economics";

/**
 * Ilustración interactiva: mediana de views de los últimos 6 meses → precio fijo por vídeo.
 * Misma regla y mismos parámetros que el alta del creador (Admin → Parámetros: CPM, redondeo, mínimo y máximo).
 * El CPM es orientación para fijar el precio; el artista paga el precio, no las views.
 */
export function EarningsSlider({ creator_name, creator_avatar, creator_avatar_alt, max_views, start_views, note, pricing }: StepsContent["earnings"] & { pricing: PricingParams }) {
  const max = Math.max(1000, max_views);
  const [v, setV] = useState(Math.min(max, Math.max(0, start_views)));
  const price = suggestedPriceEur(v, pricing);
  const pct = (v / max) * 100;
  return (
    <div>
      <div className="flex items-center gap-3">
        {creator_avatar ? (
          <Image src={creator_avatar} alt={creator_avatar_alt ?? ""} width={80} height={56} className="h-14 w-20 rounded-lg object-cover" />
        ) : (
          <div className="h-14 w-20 rounded-lg bg-[linear-gradient(135deg,var(--brand),var(--foreground))]" aria-hidden />
        )}
        <div className="text-sm leading-tight">
          <p className="font-semibold">{creator_name}</p>
          <p className="text-muted">
            Mediana de <strong className="text-foreground">{formatCompact(v)}</strong> views por vídeo
          </p>
        </div>
      </div>
      <p className="mt-4 text-xs font-medium uppercase tracking-wide text-muted">Tu precio por vídeo</p>
      <p className="text-3xl font-bold leading-none" aria-live="polite">{formatEur(price)}</p>
      <label className="mt-4 block">
        <span className="sr-only">Mediana de views de tus vídeos de los últimos 6 meses</span>
        <input
          type="range"
          min={0}
          max={max}
          step={Math.max(1, Math.round(max / 200))}
          value={v}
          onChange={(e) => setV(Number(e.target.value))}
          className="vz-range w-full"
          style={{ "--pct": `${pct}%` } as React.CSSProperties}
          aria-valuetext={`Mediana de ${formatCompact(v)} views, ${formatEur(price)} por vídeo`}
        />
      </label>
      <div className="mt-1.5 flex justify-between text-[11px] text-muted" aria-hidden>
        <span>0 views</span>
        <span>{formatCompact(max / 2)} views</span>
        <span>{formatCompact(max)} views</span>
      </div>
      {note && <p className="mt-3 text-xs text-muted">{note}</p>}
    </div>
  );
}
