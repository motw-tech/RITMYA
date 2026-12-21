import { FORMATS, FORMAT_INFO } from "@/lib/campaign-formats";
import { tierRangesFor } from "@/lib/cpm-tiers";
import { formatEur } from "@/lib/pricing";

/**
 * Lo que puede cobrar por vídeo en cada formato según su mediana de views (tramos de cpm-tiers), en tres cajas.
 * Admin (alta y ficha del creador, 21/12/2026): un vistazo a los tres rangos junto al único campo de precio.
 */
export function TierRangesPreview({ median, empty = "Sin views medidas todavía." }: { median: number | null | undefined; empty?: string }) {
  const ranges = tierRangesFor(median);
  // aria-live: al cambiar la mediana, el lector de pantalla anuncia los rangos nuevos (B15 de la auditoría final).
  if (!ranges) return <p className="text-xs text-muted" aria-live="polite">{empty}</p>;
  return (
    <div className="grid grid-cols-3 gap-2" aria-live="polite">
      {FORMATS.map((f) => (
        <div key={f} className="rounded-md border border-border bg-background px-2.5 py-1.5">
          <p className="text-[11px] text-muted">{FORMAT_INFO[f].label}</p>
          <p className="text-[13px] font-medium tabular-nums">{formatEur(ranges[f].minCents)}–{formatEur(ranges[f].maxCents)}</p>
        </div>
      ))}
    </div>
  );
}
