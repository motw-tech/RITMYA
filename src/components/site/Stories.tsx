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

/**
 * Carrusel arrastrable e infinito: tarjeta central grande, laterales pequeñas y desvanecidas.
 * Se renderizan "huecos" (slots) alrededor de la posición actual; al avanzar, los huecos existentes
 * se deslizan y el nuevo entra ya colocado por el borde, así nada cruza la pantalla.
 */
export function Stories({ content }: { content: StoriesContent }) {
  const example = content.cards.length === 0;
  const cards = example ? PLACEHOLDER : content.cards;
  const n = cards.length;
  const [pos, setPos] = useState(0); // índice "absoluto" (puede crecer sin límite)
  const [drag, setDrag] = useState<{ x0: number; dx: number } | null>(null);
  const [vw, setVw] = useState(1200);
  const paused = useRef(false);

  useEffect(() => {
    const on = () => setVw(window.innerWidth);
    on();
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);

  const W = vw < 640 ? 260 : vw < 1024 ? 320 : 360;
  const H = Math.round(W * 1.42);
  const GAP = vw < 640 ? 16 : 28;
  const step = W + GAP;

  const go = useCallback((k: number) => setPos(k), []);

  useEffect(() => {
    if (!content.autoplay_ms || n < 2) return;
    if (typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t = setInterval(() => {
      if (!paused.current && !drag) setPos((k) => k + 1);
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
    setDrag({ x0: drag.x0, dx: e.clientX - drag.x0 });
  };
  const onUp = () => {
    if (!drag) return;
    const moved = Math.round(-drag.dx / step);
    if (Math.abs(drag.dx) > step * 0.2) go(pos + (moved === 0 ? (drag.dx < 0 ? 1 : -1) : moved));
    setDrag(null);
  };

  const offset = drag ? drag.dx : 0;
  const RANGE = 3; // huecos visibles a cada lado
  const slots = Array.from({ length: RANGE * 2 + 1 }, (_, j) => pos - RANGE + j);
  const arrow = "flex h-10 w-10 items-center justify-center rounded-full bg-brand text-white shadow-[0_6px_16px_rgba(255,90,54,.35)] transition hover:scale-105 hover:bg-brand-strong active:scale-95";

  return (
    <section id="historias" className="scroll-mt-16 overflow-hidden bg-white py-16 sm:py-24" aria-label="Historias y resultados">
      <div className="mx-auto max-w-5xl px-4 text-center sm:px-6" data-reveal>
        <h2 className="text-4xl font-bold leading-[1.02] tracking-tight sm:text-6xl">
          {content.title}
          <br />
          <span className="text-brand">{content.highlight}</span>
        </h2>
        {content.subtitle && <p className="mt-5 text-lg text-muted sm:text-xl">{content.subtitle}</p>}
      </div>

      <div
        className="relative mt-10 select-none sm:mt-14 [mask-image:linear-gradient(90deg,transparent,black_12%,black_88%,transparent)]"
        data-reveal="scale"
        data-reveal-delay="150"
        style={{ height: H + 40, cursor: drag ? "grabbing" : "grab", touchAction: "pan-y" }}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onPointerLeave={onUp}
        onMouseEnter={() => (paused.current = true)}
        onMouseLeave={() => (paused.current = false)}
      >
        {slots.map((k) => {
          const c = cards[((k % n) + n) % n];
          const d = k - pos;
          const x = d * step + offset;
          const prox = Math.max(0, 1 - Math.abs(x) / step);
          const scale = 0.82 + 0.18 * prox;
          const edge = Math.abs(d) === RANGE; // el hueco del borde entra/sale sin animar
          return (
            <div
              key={k}
              className="absolute left-1/2 top-5"
              style={{
                width: W,
                height: H,
                transform: `translateX(calc(-50% + ${x}px)) scale(${scale})`,
                opacity: edge ? 0 : 0.45 + 0.55 * prox,
                zIndex: 10 - Math.abs(d),
                transition: drag || edge ? "none" : "transform .6s cubic-bezier(.2,.8,.2,1), opacity .6s",
              }}
              onClick={() => {
                if (!drag && d !== 0) go(k);
              }}
              aria-hidden={d !== 0}
            >
              <Card c={c} i={((k % n) + n) % n} example={example} />
            </div>
          );
        })}
      </div>

      {n > 1 && (
        <div className="mt-6 flex items-center justify-center gap-3" data-reveal="fade" data-reveal-delay="300">
          <button type="button" onClick={() => go(pos - 1)} className={arrow} aria-label="Anterior">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M19 12H5M11 6l-6 6 6 6" /></svg>
          </button>
          <button type="button" onClick={() => go(pos + 1)} className={arrow} aria-label="Siguiente">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
          </button>
        </div>
      )}
    </section>
  );
}
