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

function Icon({ d, size = 26 }: { d: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path d={d} />
    </svg>
  );
}

/** "2.878" → 2878; devuelve null si no es numérico. */
function parseCount(s?: string): number | null {
  if (!s) return null;
  const n = Number(s.replace(/[.\s]/g, "").replace(",", "."));
  return Number.isFinite(n) ? Math.round(n) : null;
}
const fmt = (n: number) => new Intl.NumberFormat("es-ES").format(n);

/**
 * Maqueta de móvil con un feed vertical que avanza solo cada `interval` ms.
 * Corazón y sonido son interactivos (solo en el navegador del visitante; no se guarda nada).
 */
export function PhoneFeed({ items, interval = 6500 }: { items: FeedItem[]; interval?: number }) {
  const [i, setI] = useState(0);
  const [liked, setLiked] = useState<Record<number, boolean>>({});
  const [burst, setBurst] = useState<number | null>(null);
  const [muted, setMuted] = useState(true);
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
      v.muted = muted;
      if (k === i) {
        v.currentTime = 0;
        v.play().catch(() => {});
      } else {
        v.pause();
      }
    });
  }, [i, muted]);

  const toggleLike = (k: number) => {
    setLiked((m) => ({ ...m, [k]: !m[k] }));
  };
  const doubleTap = (k: number) => {
    setLiked((m) => ({ ...m, [k]: true }));
    setBurst(k);
    setTimeout(() => setBurst((b) => (b === k ? null : b)), 700);
  };

  if (items.length === 0) return null;

  return (
    <div className="relative w-[290px] sm:w-[330px]" aria-label="Vídeos de campaña">
      {/* Marco del teléfono */}
      <div className="relative aspect-[9/19] overflow-hidden rounded-[2.8rem] border-[10px] border-foreground bg-foreground shadow-2xl">
        <div className="absolute left-1/2 top-2 z-20 h-5 w-24 -translate-x-1/2 rounded-full bg-black" aria-hidden />

        {/* Botón de sonido */}
        <button
          type="button"
          onClick={() => setMuted((m) => !m)}
          className="absolute right-3 top-9 z-20 rounded-full bg-black/30 p-1.5 text-white/95 backdrop-blur transition hover:bg-black/50"
          aria-label={muted ? "Activar sonido" : "Silenciar"}
          aria-pressed={!muted}
        >
          {muted ? (
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M11 5L6 9H3v6h3l5 4V5z" /><path d="M16 9l5 6M21 9l-5 6" /></svg>
          ) : (
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M11 5L6 9H3v6h3l5 4V5z" /><path d="M15.5 8.5a5 5 0 0 1 0 7" /><path d="M18.5 5.5a9 9 0 0 1 0 13" /></svg>
          )}
        </button>

        {/* Pista que se desliza */}
        <div className="h-full transition-transform duration-700 ease-[cubic-bezier(.2,.8,.2,1)]" style={{ transform: `translateY(-${i * 100}%)` }}>
          {items.map((it, k) => {
            const base = parseCount(it.likes);
            const likesLabel = base != null ? fmt(base + (liked[k] ? 1 : 0)) : liked[k] ? "1" : (it.likes ?? "");
            return (
              <div key={k} className="relative h-full w-full overflow-hidden bg-foreground text-white">
                {/* Zona de vídeo: doble toque = like */}
                <div className="absolute inset-0" onDoubleClick={() => doubleTap(k)}>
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
                  {burst === k && (
                    <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-brand [animation:vz-heart-burst_.7s_ease-out_forwards]" aria-hidden>
                      <Icon d={ICONS.heart} size={110} />
                    </div>
                  )}
                </div>

                {/* Degradados para legibilidad */}
                <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-black/25" />

                {/* Botonera lateral */}
                <div className="absolute bottom-20 right-3 flex flex-col items-center gap-4 text-white">
                  <span className="mb-1 flex h-10 w-10 items-center justify-center rounded-full border-2 border-white bg-brand text-sm font-bold" aria-hidden>
                    {it.handle.replace("@", "").slice(0, 1).toUpperCase()}
                  </span>
                  <button
                    type="button"
                    onClick={() => toggleLike(k)}
                    aria-pressed={!!liked[k]}
                    aria-label={liked[k] ? "Quitar me gusta" : "Me gusta"}
                    className={`flex flex-col items-center text-[11px] transition ${liked[k] ? "text-brand" : "text-white"}`}
                  >
                    <span className={liked[k] ? "[animation:vz-heart-pop_.35s_ease-out]" : ""}>
                      <Icon d={ICONS.heart} />
                    </span>
                    {likesLabel}
                  </button>
                  <div className="flex flex-col items-center text-[11px]" aria-hidden><Icon d={ICONS.comment} />{it.comments ?? ""}</div>
                  <div className="flex flex-col items-center text-[11px]" aria-hidden><Icon d={ICONS.bookmark} /></div>
                  <div className="flex flex-col items-center text-[11px]" aria-hidden><Icon d={ICONS.share} />{it.shares ?? ""}</div>
                </div>

                <div className="pointer-events-none absolute bottom-6 left-4 right-16 text-white">
                  <p className="text-sm font-semibold">{it.handle}</p>
                  {it.caption && <p className="mt-1 line-clamp-2 text-xs text-white/90">{it.caption}</p>}
                  {it.sound && (
                    <p className="mt-2 flex items-center gap-1 truncate text-[11px] text-white/80">
                      <span aria-hidden>♪</span> {it.sound}
                    </p>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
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
