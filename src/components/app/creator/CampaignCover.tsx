import Image from "next/image";
import { LazyVideo } from "./LazyVideo";
import { formatMoney } from "@/lib/pricing";
import { isOptimizableStorageImage } from "@/lib/storage-image";

/** Ancho de la portada en las rejillas de tarjetas (1 / 2 / 3 columnas): el tamaño que pide next/image. */
export const CARD_COVER_SIZES = "(min-width: 1280px) 33vw, (min-width: 768px) 50vw, 100vw";

/**
 * Portada de campaña: vídeo en bucle si lo hay, si no imagen/GIF, si no degradado.
 * `lazy` (listados): el vídeo solo se descarga y reproduce cuando la tarjeta está en pantalla y sin «reducir movimiento» (#258),
 * y la imagen se carga diferida (en la ficha, la portada está arriba y no se difiere).
 * Las imágenes del Storage del proyecto van con next/image (redimensionadas al ancho que ocupan, `sizes`); las URLs
 * externas, con un <img> normal.
 */
export function CampaignCover({ image, video, className = "", rounded = "rounded-xl", lazy = false, sizes = CARD_COVER_SIZES }: { image: string | null; video: string | null; className?: string; rounded?: string; lazy?: boolean; sizes?: string }) {
  return (
    <div className={`relative overflow-hidden bg-gradient-to-br from-brand/25 via-brand-soft to-background ${rounded} ${className}`}>
      {video && lazy ? (
        <LazyVideo src={video} poster={image ?? undefined} className="h-full w-full object-cover" />
      ) : video ? (
        <video src={video} poster={image ?? undefined} className="h-full w-full object-cover" muted autoPlay loop playsInline preload="metadata" aria-hidden="true" />
      ) : image && isOptimizableStorageImage(image) ? (
        <Image src={image} alt="" fill sizes={sizes} className="object-cover" loading={lazy ? "lazy" : "eager"} />
      ) : image ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={image} alt="" className="h-full w-full object-cover" loading={lazy ? "lazy" : undefined} decoding="async" referrerPolicy="no-referrer" />
      ) : (
        <div className="flex h-full w-full items-center justify-center text-5xl opacity-70" aria-hidden="true">🎵</div>
      )}
    </div>
  );
}

/**
 * Barra de bolsa: cuánto queda. `usedLabel`: cómo se llama lo usado (p. ej. «Usado» si incluye lo comprometido).
 * `prizes`: parte de `spent` que es la reserva de la bolsa de premios; se pinta aparte y no cuenta como gastado (#423).
 */
export function BudgetBar({ total, spent, prizes = 0, label = "disponibles", light = false, usedLabel = "Gastado", percentOnly = false }: { total: number | null; spent: number; prizes?: number; label?: string; light?: boolean; usedLabel?: string; percentOnly?: boolean }) {
  if (total == null) return null;
  const reserved = Math.min(Math.max(0, prizes), total);
  const left = Math.max(0, total - spent);
  const over = Math.max(0, spent - total);
  // El % de gastado se calcula solo sobre la parte de la bolsa que paga vídeos.
  const forVideos = total - reserved;
  const videoUsed = Math.max(0, spent - reserved);
  const pct = forVideos > 0 ? Math.min(100, Math.round((videoUsed / forVideos) * 100)) : 0;
  const usedWidth = total > 0 ? Math.min(100, (videoUsed / total) * 100) : 0;
  const prizeWidth = total > 0 ? Math.min(100 - usedWidth, (reserved / total) * 100) : 0;
  const eur = (c: number) => formatMoney(c);
  // Creadores: solo el % de la campaña completada, nunca el presupuesto en euros (reunión del 06/11/2026).
  if (percentOnly) {
    const done = over ? 100 : pct;
    return (
      <div>
        <div className="flex items-baseline justify-between text-xs">
          <span className={light ? "text-foreground" : "text-foreground"}>Completada al <strong className="text-sm">{done} %</strong></span>
          <span className={light ? "text-muted" : "text-dim"}>{done >= 90 ? "¡Quedan pocas plazas!" : `${100 - done} % por cubrir`}</span>
        </div>
        <div className={`mt-1 h-1.5 overflow-hidden rounded-full ${light ? "bg-border" : "bg-foreground/[0.07]"}`}>
          <div className="h-full rounded-full bg-gradient-to-r from-brand to-[#ffb199]" style={{ width: `${done}%` }} />
        </div>
      </div>
    );
  }
  return (
    <div>
      <div className="flex items-baseline justify-between text-xs">
        <span className={light ? "text-foreground" : "text-foreground"}><strong className="text-sm">{eur(left)}</strong> {label}</span>
        <span className={light ? "text-muted" : "text-dim"}>de {eur(total)}</span>
      </div>
      <div className={`mt-1 flex h-1.5 overflow-hidden rounded-full ${light ? "bg-border" : "bg-foreground/[0.07]"}`}>
        <div className={`h-full rounded-full ${over ? "bg-danger" : "bg-gradient-to-r from-brand to-[#ffb199]"}`} style={{ width: `${over ? 100 : usedWidth}%` }} />
        {!over && prizeWidth > 0 && <div className={`ml-auto h-full ${light ? "bg-muted/40" : "bg-foreground/10"}`} style={{ width: `${prizeWidth}%` }} />}
      </div>
      <p className={`mt-1 text-[11px] ${over ? "text-danger" : light ? "text-muted" : "text-dim"}`}>
        {over ? `${usedLabel} por encima del presupuesto: +${eur(over)}` : reserved > 0 ? `${usedLabel} ${pct} % de lo que paga vídeos · ${eur(reserved)} para premios (top 3)` : `${usedLabel} ${pct} %`}
      </p>
    </div>
  );
}
