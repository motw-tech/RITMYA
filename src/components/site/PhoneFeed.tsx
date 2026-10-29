"use client";
import { useEffect, useRef, useState } from "react";

export interface FeedItem {
  /** URL de un mp4 (vertical). Si falta, se muestra una tarjeta ilustrativa. */
  src?: string;
  poster?: string;
  handle: string;
  caption?: string;
  sound?: string;
  likes?: string;
  comments?: string;
  shares?: string;
}

const ICONS = {
  heart: "M12 21s-7-4.6-9.3-8.6C.9 9.2 2.6 5.5 6.2 5.1c2-.2 3.6.8 4.6 2.2 1-1.4 2.6-2.4 4.6-2.2 3.6.4 5.3 4.1 3.5 7.3C19 16.4 12 21 12 21z",
  comment: "M21 12a8 8 0 0 1-11.6 7.1L4 20l1.2-4.4A8 8 0 1 1 21 12z",
  bookmark: "M6 3h12v18l-6-4-6 4z",
  share: "M14 5l7 6-7 6v-4C8 13 5 15 3 19c0-6 4-10 11-10z",
};

function Icon({ d }: { d: string }) {
  return (
    <svg width="26" height="26" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path d={d} />
    </svg>
  );
}

/**
 * Maqueta de móvil con un feed vertical que avanza solo cada `interval` ms.
 * Reproduce el mp4 activo en silencio; pausa el resto. Con prefers-reduced-motion no avanza.
 */
export function PhoneFeed({ items, interval = 6500 }: { items: FeedItem[]; interval?: number }) {
  const [i, setI] = useState(0);
  const videos = useRef<(HTMLVideoElement | null)[]>([]);

  useEffect(() => {
    if (items.length < 2) return;
    if (typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t = setInterval(() => setI((n) => (n + 1) % items.length), interval);
    return () => clearInterval(t);
  }, [items.length, interval]);

  useEffect(() => {
    videos.current.forEach((v, k) => {
      if (!v) return;
      if (k === i) {
        v.currentTime = 0;
        v.play().catch(() => {});
      } else {
        v.pause();
      }
    });
  }, [i]);

  if (items.length === 0) return null;

  return (
    <div className="relative mx-auto w-[280px] sm:w-[300px]" aria-label="Vídeos de campaña (ejemplos)">
      {/* Marco del teléfono */}
      <div className="relative aspect-[9/19] overflow-hidden rounded-[2.6rem] border-[10px] border-foreground bg-foreground shadow-2xl">
        <div className="absolute left-1/2 top-2 z-20 h-5 w-24 -translate-x-1/2 rounded-full bg-black" aria-hidden />
        {/* Pista que se desliza */}
        <div className="h-full transition-transform duration-700 ease-[cubic-bezier(.2,.8,.2,1)]" style={{ transform: `translateY(-${i * 100}%)` }}>
          {items.map((it, k) => (
            <div key={k} className="relative h-full w-full overflow-hidden bg-foreground text-white">
              {it.src ? (
                <video
                  ref={(el) => {
                    videos.current[k] = el;
                  }}
                  className="h-full w-full object-cover"
                  src={it.src}
                  poster={it.poster}
                  muted
                  playsInline
                  loop
                  preload={k === 0 ? "auto" : "metadata"}
                  autoPlay={k === 0}
                />
              ) : (
                <div className="absolute inset-0 bg-[radial-gradient(circle_at_30%_25%,rgba(255,90,54,.6),transparent_55%),radial-gradient(circle_at_75%_85%,rgba(199,244,100,.35),transparent_50%),linear-gradient(180deg,#1a2238,#14213d)]">
                  <span className="absolute left-3 top-9 rounded-full bg-white/15 px-2 py-0.5 text-[10px] uppercase tracking-wide text-white/80">Ejemplo</span>
                </div>
              )}
              {/* Capa de interfaz estilo vídeo corto */}
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-black/20" />
              <div className="absolute right-3 top-9 text-white/90" aria-hidden>
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M11 5L6 9H3v6h3l5 4V5zM16 9l5 6M21 9l-5 6" /></svg>
              </div>
              <div className="absolute bottom-20 right-3 flex flex-col items-center gap-4 text-white" aria-hidden>
                <span className="mb-1 flex h-10 w-10 items-center justify-center rounded-full border-2 border-white bg-brand text-sm font-bold">{it.handle.replace("@", "").slice(0, 1).toUpperCase()}</span>
                <div className="flex flex-col items-center text-[11px]"><Icon d={ICONS.heart} />{it.likes ?? ""}</div>
                <div className="flex flex-col items-center text-[11px]"><Icon d={ICONS.comment} />{it.comments ?? ""}</div>
                <div className="flex flex-col items-center text-[11px]"><Icon d={ICONS.bookmark} /></div>
                <div className="flex flex-col items-center text-[11px]"><Icon d={ICONS.share} />{it.shares ?? ""}</div>
              </div>
              <div className="absolute bottom-6 left-4 right-16 text-white">
                <p className="text-sm font-semibold">{it.handle}</p>
                {it.caption && <p className="mt-1 line-clamp-2 text-xs text-white/90">{it.caption}</p>}
                {it.sound && (
                  <p className="mt-2 flex items-center gap-1 truncate text-[11px] text-white/80">
                    <span aria-hidden>♪</span> {it.sound}
                  </p>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
      {/* Indicador de posición */}
      {items.length > 1 && (
        <div className="mt-3 flex justify-center gap-1.5" aria-hidden>
          {items.map((_, k) => (
            <span key={k} className={`h-1.5 rounded-full transition-all ${k === i ? "w-5 bg-brand" : "w-1.5 bg-border"}`} />
          ))}
        </div>
      )}
    </div>
  );
}
