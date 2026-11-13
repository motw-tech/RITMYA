"use client";
import { useEffect, useRef, useSyncExternalStore } from "react";
import type { HeroVideoItem } from "@/lib/config";

/** Posiciones de las tarjetas flotantes (porcentajes del viewport), con escala, rotación y desenfoque = profundidad. */
const SLOTS = [
  { x: 6, y: 34, s: 0.9, rot: -8, blur: 3, dur: 11 },
  { x: 14, y: 70, s: 0.8, rot: 6, blur: 5, dur: 13 },
  { x: 22, y: 2, s: 0.95, rot: -4, blur: 0, dur: 10 },
  { x: 36, y: 62, s: 0.6, rot: 5, blur: 6, dur: 12 },
  { x: 60, y: 68, s: 0.75, rot: -6, blur: 2, dur: 14 },
  { x: 72, y: 40, s: 0.65, rot: 9, blur: 7, dur: 9 },
  { x: 80, y: 8, s: 1.0, rot: 4, blur: 0, dur: 12 },
  { x: 88, y: 50, s: 0.85, rot: -5, blur: 4, dur: 11 },
  { x: 48, y: 4, s: 0.55, rot: 3, blur: 8, dur: 13 },
  { x: 92, y: 80, s: 0.7, rot: -10, blur: 3, dur: 10 },
];

const GRADIENTS = [
  "linear-gradient(160deg,#ff5a36,#3b1d16)",
  "linear-gradient(160deg,#1f2a4d,#0b0f1f)",
  "linear-gradient(160deg,#6d28d9,#1a1033)",
  "linear-gradient(160deg,#0ea5e9,#0b2a3a)",
  "linear-gradient(160deg,#c7f464,#1f3a10)",
];

/**
 * Portadas por el optimizador de imágenes de Next (/_next/image) a 384 px de ancho (calidad 75, la única que admite el optimizador): las tarjetas miden como mucho
 * ~160 px (×2 en pantallas retina) y las originales pesan 100–200 KB cada una (13/11/2026). Solo las de nuestro
 * Storage (next.config.ts → images.remotePatterns); una URL de otro sitio se usa tal cual.
 */
function small(src: string | undefined): string | undefined {
  if (!src || !/^https?:\/\/[^/]+\/storage\/v1\/object\/public\//.test(src)) return src;
  return `/_next/image?url=${encodeURIComponent(src)}&w=384&q=75`;
}

/** Solo las dos tarjetas nítidas (blur 0) reproducen vídeo; el resto enseña la portada. */
const PLAYING_SLOTS = new Set([2, 6]);
const PAUSE_KEY = "vz-auth-motion";

/** ¿Se pueden reproducir vídeos? No con "reducir movimiento", ni en pantallas pequeñas, ni con ahorro de datos. */
function canPlay(): boolean {
  if (typeof window === "undefined") return false;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return false;
  if (!window.matchMedia("(min-width: 768px)").matches) return false;
  const conn = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  if (conn?.saveData) return false;
  return true;
}

/** Preferencia "Pausar fondo" guardada en el navegador (si se puede). */
const pauseListeners = new Set<() => void>();
function readPaused(): boolean {
  try {
    return localStorage.getItem(PAUSE_KEY) === "off";
  } catch {
    return false;
  }
}
function writePaused(v: boolean) {
  try {
    localStorage.setItem(PAUSE_KEY, v ? "off" : "on");
  } catch {
    // sin almacenamiento: no se recuerda entre visitas
  }
  pauseListeners.forEach((l) => l());
}
const subscribePaused = (l: () => void) => {
  pauseListeners.add(l);
  return () => {
    pauseListeners.delete(l);
  };
};

/**
 * Fondo de la pantalla de acceso. Los vídeos usan preload="none" y solo se cargan y reproducen (dos como máximo)
 * cuando el dispositivo lo permite; se pausan cuando la pestaña no se ve. Botón para parar todo el movimiento (WCAG 2.2.2).
 */
export function FloatingCards({ items, motion = true }: { items: HeroVideoItem[]; motion?: boolean }) {
  const paused = useSyncExternalStore(subscribePaused, readPaused, () => false);
  const videos = useRef<(HTMLVideoElement | null)[]>([]);

  useEffect(() => {
    const list = videos.current.filter((v): v is HTMLVideoElement => !!v);
    if (!list.length) return;
    const sync = () => {
      const play = motion && !paused && canPlay() && document.visibilityState === "visible";
      for (const v of list) {
        if (play) v.play().catch(() => undefined);
        else v.pause();
      }
    };
    sync();
    document.addEventListener("visibilitychange", sync);
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    mq.addEventListener("change", sync);
    return () => {
      document.removeEventListener("visibilitychange", sync);
      mq.removeEventListener("change", sync);
    };
  }, [motion, paused]);

  const toggle = () => writePaused(!paused);

  return (
    <>
      <div aria-hidden className={`pointer-events-none absolute inset-0 overflow-hidden opacity-60 sm:opacity-100 ${paused ? "vz-still" : ""}`}>
        {SLOTS.map((p, i) => {
          const it = items.length ? items[i % items.length] : undefined;
          const video = motion && PLAYING_SLOTS.has(i) && it?.src;
          return (
            <div
              key={i}
              className="vz-float absolute"
              style={{ left: `${p.x}%`, top: `${p.y}%`, "--rot": `${p.rot}deg`, "--dur": `${p.dur}s`, filter: p.blur ? `blur(${p.blur}px)` : undefined, opacity: p.blur > 4 ? 0.55 : 0.9 } as React.CSSProperties}
            >
              <div className="relative overflow-hidden rounded-xl bg-[#1a1a1f] shadow-2xl" style={{ width: 120 * p.s, height: 213 * p.s }}>
                {video ? (
                  <video
                    ref={(el) => {
                      videos.current[i] = el;
                    }}
                    src={it.src}
                    poster={small(it.poster)}
                    className="h-full w-full object-cover"
                    muted
                    loop
                    playsInline
                    preload="none"
                  />
                ) : it?.poster ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={small(it.poster)} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
                ) : (
                  <div className="h-full w-full" style={{ background: GRADIENTS[i % GRADIENTS.length] }} />
                )}
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent p-2 text-[9px] text-white/90" style={{ fontSize: 9 * Math.max(0.8, p.s) }}>
                  <p className="font-semibold">{it?.handle ?? "@creador"}</p>
                  <p className="text-white/70">{it?.likes ? `${it.likes} me gusta` : "Vídeo con tu sound"}</p>
                </div>
              </div>
            </div>
          );
        })}
      </div>
      <button
        type="button"
        onClick={toggle}
        aria-pressed={paused}
        className="absolute bottom-3 right-3 z-20 rounded-full border border-white/15 bg-black/40 px-3 py-1 text-[11px] font-semibold text-white/75 backdrop-blur hover:text-white"
      >
        {paused ? "Reanudar fondo" : "Pausar fondo"}
      </button>
    </>
  );
}
