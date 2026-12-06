"use client";
import Image from "next/image";
import { useCallback, useEffect, useRef, useState } from "react";
import type { StoriesContent, StoryCard } from "@/lib/site-content";
import { THEME_GRADIENTS } from "./theme-gradients";

/** Tarjetas de muestra: solo en la vista previa del admin, nunca en la web pública. */
const PLACEHOLDER: StoryCard[] = [
  { kind: "result", title: "Tu artista", subtitle: "Single de verano", stats: [{ label: "Influencers", value: "—" }, { label: "Vídeos", value: "—" }, { label: "Views a 30 días", value: "—" }, { label: "CPM real", value: "—" }] },
  { kind: "review", title: "Tu influencer", subtitle: "Influencer", quote: "Aquí irá la opinión real de una influencer que haya trabajado en tus campañas." },
  { kind: "result", title: "Tu sello", subtitle: "Lanzamiento", stats: [{ label: "Influencers", value: "—" }, { label: "Vídeos", value: "—" }] },
];

function Card({ c, i, example }: { c: StoryCard; i: number; example: boolean }) {
  return (
    <article className="relative h-full w-full overflow-hidden rounded-3xl bg-foreground text-white ring-1 ring-black/5">
      {c.image ? (
        <Image src={c.image} alt={c.image_alt || c.title} fill sizes="(min-width: 1024px) 360px, (min-width: 640px) 320px, 260px" className="object-cover" draggable={false} />
      ) : (
        <div className="absolute inset-0" style={{ background: THEME_GRADIENTS[i % THEME_GRADIENTS.length] }} />
      )}
      <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/30 to-black/5" />
      {example && <span className="absolute right-3 top-3 rounded-full bg-black/50 px-2.5 py-1 text-xs font-semibold uppercase tracking-wide">Ejemplo</span>}
      {c.kind === "result" && (
        <span className="absolute left-4 top-4 rounded-full bg-brand-ink px-2.5 py-1 text-xs font-semibold uppercase tracking-wide">Campaña</span>
      )}
      <div className="absolute inset-x-0 bottom-0 p-5">
        <h3 className="text-lg font-bold leading-tight">{c.title}</h3>
        <p className="text-sm text-white/80">{c.subtitle}</p>
        {c.kind === "review" && c.quote && <p className="mt-3 text-[15px] font-medium leading-snug">“{c.quote}”</p>}
        {c.kind === "result" && c.stats && c.stats.length > 0 && (
          <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2">
            {c.stats.slice(0, 4).map((s) => (
              <div key={s.label} className="min-w-0 rounded-xl bg-white/12 px-3 py-2 backdrop-blur-sm">
                <dt className="text-[11px] uppercase tracking-wide text-white/80">{s.label}</dt>
                <dd className="break-words text-base font-bold leading-tight sm:text-lg">{s.value}</dd>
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
 * El tamaño de las tarjetas sale de CSS por breakpoint (--w, --gap), así el HTML del servidor ya tiene su tamaño final
 * (sin salto al hidratar). Se maneja con arrastre, con los botones y con ←/→ cuando tiene el foco.
 * En la web pública solo aparece con tarjetas reales; `preview` (admin) muestra tarjetas de ejemplo si no hay.
 */
export function Stories({ content, preview = false }: { content: StoriesContent; preview?: boolean }) {
  const example = content.cards.length === 0;
  const cards = example ? PLACEHOLDER : content.cards;
  const n = cards.length;
  const [pos, setPos] = useState(0); // índice "absoluto" (puede crecer sin límite)
  const [drag, setDrag] = useState<{ x0: number; dx: number; step: number } | null>(null);
  const [paused, setPaused] = useState(false);
  const hover = useRef(false);
  const stage = useRef<HTMLDivElement>(null);

  const go = useCallback((k: number) => setPos(k), []);

  useEffect(() => {
    if (!content.autoplay_ms || n < 2 || paused) return;
    if (typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t = setInterval(() => {
      if (!hover.current && !drag) setPos((k) => k + 1);
    }, content.autoplay_ms);
    return () => clearInterval(t);
  }, [content.autoplay_ms, n, drag, paused]);

  if ((!content.enabled && !preview) || n === 0 || (example && !preview)) return null;

  /** Distancia entre tarjetas en px (lee las variables CSS del escenario). */
  const stepPx = () => {
    const el = stage.current;
    if (!el) return 300;
    const cs = getComputedStyle(el);
    return (parseFloat(cs.getPropertyValue("--w")) || 260) + (parseFloat(cs.getPropertyValue("--gap")) || 16);
  };
  const onDown = (e: React.PointerEvent) => {
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    hover.current = true;
    setDrag({ x0: e.clientX, dx: 0, step: stepPx() });
  };
  const onMove = (e: React.PointerEvent) => {
    if (!drag) return;
    setDrag({ ...drag, dx: e.clientX - drag.x0 });
  };
  const onUp = (e: React.PointerEvent) => {
    if (e.pointerType !== "mouse") hover.current = false;
    if (!drag) return;
    const moved = Math.round(-drag.dx / drag.step);
    if (Math.abs(drag.dx) > drag.step * 0.2) go(pos + (moved === 0 ? (drag.dx < 0 ? 1 : -1) : moved));
    setDrag(null);
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowRight") {
      e.preventDefault();
      go(pos + 1);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      go(pos - 1);
    }
  };

  const RANGE = 3; // huecos visibles a cada lado
  const slots = Array.from({ length: RANGE * 2 + 1 }, (_, j) => pos - RANGE + j);
  const current = ((pos % n) + n) % n;
  const arrow = "flex h-10 w-10 items-center justify-center rounded-full bg-brand-ink text-white shadow-[0_6px_16px_color-mix(in_srgb,var(--brand)_35%,transparent)] transition hover:scale-105 hover:bg-foreground active:scale-95 motion-reduce:transition-none";

  return (
    <section id="historias" className="scroll-mt-20 overflow-hidden bg-surface py-16 sm:py-24" aria-labelledby="historias-titulo">
      <div className="mx-auto max-w-5xl px-4 text-center sm:px-6" data-reveal>
        <h2 id="historias-titulo" className="text-4xl font-bold leading-[1.02] tracking-tight sm:text-6xl">
          {content.title}
          <br />
          <span className="text-brand-display">{content.highlight}</span>
        </h2>
        {content.subtitle && <p className="mt-5 text-lg text-muted sm:text-xl">{content.subtitle}</p>}
      </div>

      <div
        ref={stage}
        role="region"
        aria-roledescription="carrusel"
        aria-label="Historias y resultados (usa las flechas izquierda y derecha)"
        tabIndex={0}
        onKeyDown={onKey}
        className="relative mt-10 h-[calc(var(--w)*1.42_+_40px)] select-none rounded-3xl [--gap:16px] [--w:260px] [mask-image:linear-gradient(90deg,transparent,black_12%,black_88%,transparent)] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand sm:mt-14 sm:[--gap:28px] sm:[--w:320px] lg:[--w:360px]"
        data-reveal="scale"
        data-reveal-delay="150"
        style={{ cursor: drag ? "grabbing" : "grab", touchAction: "pan-y" }}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onPointerLeave={onUp}
        onMouseEnter={() => (hover.current = true)}
        onMouseLeave={() => (hover.current = false)}
        onFocus={() => (hover.current = true)}
        onBlur={() => (hover.current = false)}
      >
        {slots.map((k) => {
          const idx = ((k % n) + n) % n;
          const c = cards[idx];
          const d = k - pos;
          const dragFrac = drag ? drag.dx / drag.step : 0;
          const prox = Math.max(0, 1 - Math.abs(d + dragFrac));
          const scale = 0.82 + 0.18 * prox;
          const edge = Math.abs(d) === RANGE; // el hueco del borde entra/sale sin animar
          return (
            <div
              key={k}
              className="absolute left-1/2 top-5 h-[calc(var(--w)*1.42)] w-[var(--w)] motion-reduce:!transition-none"
              style={{
                transform: `translateX(calc(-50% + (var(--w) + var(--gap)) * ${d} + ${drag ? drag.dx : 0}px)) scale(${scale})`,
                opacity: edge ? 0 : 0.45 + 0.55 * prox,
                zIndex: 10 - Math.abs(d),
                transition: drag || edge ? "none" : "transform .6s cubic-bezier(.2,.8,.2,1), opacity .6s",
              }}
              onClick={() => {
                if (!drag && d !== 0) go(k);
              }}
              {...(d === 0 ? { role: "group", "aria-roledescription": "diapositiva", "aria-label": `${idx + 1} de ${n}: ${c.title}` } : { "aria-hidden": true })}
            >
              <Card c={c} i={idx} example={example} />
            </div>
          );
        })}
      </div>
      <p className="sr-only" aria-live="polite">
        Historia {current + 1} de {n}: {cards[current].title}
      </p>

      {n > 1 && (
        <div className="mt-6 flex items-center justify-center gap-3" data-reveal="fade" data-reveal-delay="300">
          <button type="button" onClick={() => go(pos - 1)} className={arrow} aria-label="Historia anterior">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M19 12H5M11 6l-6 6 6 6" /></svg>
          </button>
          {content.autoplay_ms > 0 && (
            <button type="button" onClick={() => setPaused((p) => !p)} aria-pressed={paused} className="rounded-full px-3 py-1 text-xs font-medium text-muted transition hover:bg-foreground/5 hover:text-foreground motion-reduce:hidden">
              {paused ? "Reanudar" : "Pausar"}
            </button>
          )}
          <button type="button" onClick={() => go(pos + 1)} className={arrow} aria-label="Historia siguiente">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M5 12h14M13 6l6 6-6 6" /></svg>
          </button>
        </div>
      )}
    </section>
  );
}
