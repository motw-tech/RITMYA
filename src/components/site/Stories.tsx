"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { StoriesContent, StoryCard } from "@/lib/config";

const PLACEHOLDER: StoryCard[] = [
  { kind: "result", title: "Tu artista", subtitle: "Single de verano", stats: [{ label: "Creadores", value: "24" }, { label: "Vídeos", value: "31" }, { label: "Views a 30 días", value: "1,8M" }, { label: "CPM real", value: "4,2 €" }] },
  { kind: "review", title: "Tu creadora", subtitle: "Creadora · 120K views de media", quote: "Sabes lo que cobras antes de grabar y el artista aprueba el borrador. Cero sorpresas." },
  { kind: "result", title: "Tu sello", subtitle: "Lanzamiento con 3 artistas", stats: [{ label: "Creadores", value: "40" }, { label: "Vídeos", value: "52" }, { label: "Views a 30 días", value: "3,1M" }, { label: "CPM real", value: "3,8 €" }] },
  { kind: "review", title: "Tu creador", subtitle: "Creador · 60K views de media", quote: "Pegué el link, lo verificaron y a las 48 horas tenía el pago. Así da gusto." },
  { kind: "result", title: "Tu artista", subtitle: "Remix", stats: [{ label: "Creadores", value: "12" }, { label: "Vídeos", value: "15" }, { label: "Views a 30 días", value: "640K" }, { label: "CPM real", value: "4,9 €" }] },
];

const GRADIENTS = [
  "linear-gradient(160deg,#ff5a36 0%,#14213d 100%)",
  "linear-gradient(160deg,#14213d 0%,#7b3fe4 100%)",
  "linear-gradient(160deg,#c7f464 0%,#14213d 100%)",
  "linear-gradient(160deg,#0ea5e9 0%,#ff5a36 100%)",
  "linear-gradient(160deg,#7b3fe4 0%,#ff5a36 100%)",
];

function Card({ c, i, example }: { c: StoryCard; i: number; example: boolean }) {
  return (
    <article className="relative h-full w-full overflow-hidden rounded-3xl bg-foreground text-white ring-1 ring-black/5">
      {c.image ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={c.image} alt="" className="absolute inset-0 h-full w-full object-cover" draggable={false} />
      ) : (
        <div className="absolute inset-0" style={{ background: GRADIENTS[i % GRADIENTS.length] }} />
      )}
      <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/30 to-black/5" />
      {example && <span className="absolute right-3 top-3 rounded-full bg-white/20 px-2 py-0.5 text-[10px] uppercase tracking-wide">Ejemplo</span>}
      {c.kind === "result" && (
        <span className="absolute left-4 top-4 rounded-full bg-brand px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide">Campaña</span>
      )}
      <div className="absolute inset-x-0 bottom-0 p-5">
        <p className="text-lg font-bold leading-tight">{c.title}</p>
        <p className="text-sm text-white/80">{c.subtitle}</p>
        {c.kind === "review" && c.quote && <p className="mt-3 text-[15px] font-medium leading-snug">“{c.quote}”</p>}
        {c.kind === "result" && c.stats && c.stats.length > 0 && (
          <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2">
            {c.stats.slice(0, 4).map((s) => (
              <div key={s.label} className="rounded-xl bg-white/12 px-3 py-2 backdrop-blur-sm">
                <dt className="text-[10px] uppercase tracking-wide text-white/70">{s.label}</dt>
                <dd className="text-lg font-bold leading-tight">{s.value}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>
    </article>
  );
}

/** Carrusel arrastrable: tarjeta central grande, laterales pequeñas y desvanecidas. */
export function Stories({ content }: { content: StoriesContent }) {
  const example = content.cards.length === 0;
  const cards = example ? PLACEHOLDER : content.cards;
  const n = cards.length;
  const [i, setI] = useState(Math.min(1, n - 1));
  const [drag, setDrag] = useState<{ x0: number; dx: number } | null>(null);
  const [vw, setVw] = useState(1200);
  const paused = useRef(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const on = () => setVw(window.innerWidth);
    on();
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);

  const W = vw < 640 ? 260 : vw < 1024 ? 320 : 360; // ancho de tarjeta
  const H = Math.round(W * 1.42);
  const GAP = vw < 640 ? 16 : 28;
  const step = W + GAP;

  const go = useCallback((k: number) => setI(Math.max(0, Math.min(n - 1, k))), [n]);

  useEffect(() => {
    if (!content.autoplay_ms || n < 2) return;
    if (typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t = setInterval(() => {
      if (!paused.current && !drag) setI((k) => (k + 1) % n);
    }, content.autoplay_ms);
    return () => clearInterval(t);
  }, [content.autoplay_ms, n, drag]);

  if (!content.enabled || n === 0) return null;

  const onDown = (e: React.PointerEvent) => {
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setDrag({ x0: e.clientX, dx: 0 });
  };
  const onMove = (e: React.PointerEvent) => {
    if (!drag) return;
    let dx = e.clientX - drag.x0;
    if ((i === 0 && dx > 0) || (i === n - 1 && dx < 0)) dx *= 0.35; // freno en los extremos
    setDrag({ x0: drag.x0, dx });
  };
  const onUp = () => {
    if (!drag) return;
    const moved = Math.round(-drag.dx / step);
    const threshold = step * 0.2;
    if (Math.abs(drag.dx) > threshold) go(i + (moved === 0 ? (drag.dx < 0 ? 1 : -1) : moved));
    setDrag(null);
  };

  const offset = drag ? drag.dx : 0;
  return (
    <section className="overflow-hidden bg-white py-16 sm:py-24" aria-label="Historias y resultados">
      <div className="mx-auto max-w-5xl px-4 text-center sm:px-6">
        <h2 className="text-4xl font-bold leading-[1.02] tracking-tight sm:text-6xl">
          {content.title}
          <br />
          <span className="text-brand">{content.highlight}</span>
        </h2>
        {content.subtitle && <p className="mt-5 text-lg text-muted sm:text-xl">{content.subtitle}</p>}
      </div>

      <div
        ref={wrapRef}
        className="relative mt-10 select-none sm:mt-14 [mask-image:linear-gradient(90deg,transparent,black_12%,black_88%,transparent)]"
        style={{ height: H + 40, cursor: drag ? "grabbing" : "grab", touchAction: "pan-y" }}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onPointerLeave={onUp}
        onMouseEnter={() => (paused.current = true)}
        onMouseLeave={() => (paused.current = false)}
      >
        {cards.map((c, k) => {
          const d = k - i; // distancia al índice activo (sin bucle: nada cruza la pantalla)
          const x = d * step + offset;
          const prox = Math.max(0, 1 - Math.abs(x) / step); // 1 en el centro, 0 a una tarjeta de distancia
          const scale = 0.82 + 0.18 * prox;
          const far = Math.abs(d) > 2; // fuera de pantalla: se recoloca sin animación
          const opacity = far ? 0 : 0.45 + 0.55 * prox;
          return (
            <div
              key={k}
              className="absolute left-1/2 top-5"
              style={{
                width: W,
                height: H,
                transform: `translateX(calc(-50% + ${x}px)) scale(${scale})`,
                opacity,
                zIndex: 10 - Math.abs(d),
                visibility: far ? "hidden" : "visible",
                transition: drag || far ? "none" : "transform .6s cubic-bezier(.2,.8,.2,1), opacity .6s",
              }}
              onClick={() => {
                if (!drag && d !== 0) go(k);
              }}
              aria-hidden={d !== 0}
            >
              <Card c={c} i={k} example={example} />
            </div>
          );
        })}
      </div>

      {n > 1 && (
        <div className="mt-5 flex items-center justify-center gap-2">
          <button
            type="button"
            onClick={() => go(i - 1)}
            disabled={i === 0}
            className="flex h-9 w-9 items-center justify-center rounded-full border border-border bg-white text-foreground transition hover:bg-foreground/5 disabled:opacity-30"
            aria-label="Anterior"
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M19 12H5M11 6l-6 6 6 6" /></svg>
          </button>
          <button
            type="button"
            onClick={() => go(i + 1)}
            disabled={i === n - 1}
            className="flex h-9 w-9 items-center justify-center rounded-full border border-border bg-white text-foreground transition hover:bg-foreground/5 disabled:opacity-30"
            aria-label="Siguiente"
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
          </button>
        </div>
      )}
    </section>
  );
}
