"use client";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { swipeAxis, swipeOffset, swipeResult } from "@/lib/app-swipe";
import { haptic } from "@/lib/native";

export interface Segment {
  /** Va en la URL (?apartado=…), así una notificación push puede abrir un apartado concreto. */
  id: string;
  label: string;
  /** Punto naranja: el apartado tiene algo por hacer. */
  dot?: boolean;
  /** Ocupa casi el doble de ancho («Pendientes de publicar»). */
  wide?: boolean;
  /** Letra de 12 px, para que quepa en dos líneas. */
  small?: boolean;
}

/**
 * Lo que no cuenta como deslizar para cambiar de apartado: un gesto que empieza sobre un campo, una barra o algo marcado
 * con data-no-swipe. Sobre tarjetas, enlaces y botones sí se desliza (audio de Joan, 10/12/2026): casi todo el contenido
 * son tarjetas y antes el gesto apenas se activaba. Un toque sigue abriendo la tarjeta; un deslizamiento, no.
 */
const NO_SWIPE = "input, select, textarea, [contenteditable='true'], [role='slider'], [data-no-swipe]";
const PARAM = "apartado";

/** ¿El dedo empieza dentro de algo con scroll horizontal propio (una fila de tarjetas)? Entonces el gesto es suyo. */
function inHorizontalScroller(target: Element, stop: Element): boolean {
  for (let el: Element | null = target; el && el !== stop; el = el.parentElement) {
    if (el.scrollWidth > el.clientWidth + 1) {
      const ox = getComputedStyle(el).overflowX;
      if (ox === "auto" || ox === "scroll") return true;
    }
  }
  return false;
}

/**
 * Tras deslizar, el clic que el navegador pueda mandar al soltar no abre la tarjeta (antes que el de AppShell). Solo ese:
 * uno en el mismo sitio y enseguida. Normalmente no llega ninguno, y el siguiente toque de verdad (otra tarjeta, una
 * pestaña) no se pierde (revisión de la app, 11/12/2026: antes se tragaba el primer clic de los 400 ms siguientes).
 */
function swallowClickAt(x: number, y: number) {
  const until = performance.now() + 350;
  const stop = (e: MouseEvent) => {
    window.removeEventListener("click", stop, { capture: true });
    if (performance.now() > until || Math.hypot(e.clientX - x, e.clientY - y) > 30) return;
    e.preventDefault();
    e.stopPropagation();
  };
  window.addEventListener("click", stop, { capture: true });
  window.setTimeout(() => window.removeEventListener("click", stop, { capture: true }), 400);
}

const reducedMotion = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/**
 * Barra de apartados de la app (especificación del 20/11/2026): un solo contenedor redondeado dividido en segmentos,
 * el activo en blanco y, sin números, un punto naranja en los que tienen algo por hacer. Se cambia tocando o deslizando
 * a izquierda o derecha sobre el contenido. Los apartados se pintan en el servidor (`panels`, en el mismo orden que
 * `segments`) y aquí solo se enseña el activo; el elegido se guarda en la URL sin recargar.
 */
export function SegmentedTabs({ segments, panels, initial, label }: { segments: Segment[]; panels: React.ReactNode[]; initial?: string; label: string }) {
  const first = segments.findIndex((s) => s.id === initial);
  const [active, setActive] = useState(first >= 0 ? first : 0);
  // Si el servidor manda otro apartado (un enlace a ?apartado=… desde la misma página, p. ej. un aviso), se respeta,
  // como en ClientTabs: antes la URL cambiaba y seguía viéndose el apartado anterior.
  const [prevInitial, setPrevInitial] = useState(initial);
  if (initial !== prevInitial) {
    setPrevInitial(initial);
    if (first >= 0) setActive(first);
  }
  const baseId = useId();
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const touch = useRef<{ x: number; y: number; t: number; axis: "x" | "y" | null; dx: number } | null>(null);
  const track = useRef<HTMLDivElement | null>(null);
  // Cada apartado recuerda hasta dónde se había bajado; al cambiar, si la barra había quedado arriba fuera de la vista,
  // se vuelve a ella (antes se aterrizaba a media lista del otro apartado; revisión de la app, 11/12/2026).
  const bar = useRef<HTMLDivElement | null>(null);
  const segScroll = useRef<Record<number, number>>({});
  const switched = useRef(false);
  /** Lado por el que entra el apartado nuevo (1: desde la derecha), para animarlo al pintarse. */
  const enterFrom = useRef<number>(0);

  // Al volver atrás/adelante en el historial, el apartado sigue a la URL.
  useEffect(() => {
    const onPop = () => {
      const i = segments.findIndex((s) => s.id === new URLSearchParams(window.location.search).get(PARAM));
      setActive(i >= 0 ? i : 0);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [segments]);

  // El apartado nuevo entra por el lado hacia el que se deslizó (o por el que corresponde al tocar la barra), sin esperar
  // a nada: ya está pintado, solo estaba oculto.
  useLayoutEffect(() => {
    if (switched.current && bar.current) {
      switched.current = false;
      const barTop = bar.current.getBoundingClientRect().top + window.scrollY - 72;
      const saved = segScroll.current[active] ?? 0;
      if (window.scrollY > barTop) window.scrollTo(0, Math.max(barTop, saved));
    }
    const el = track.current;
    const dir = enterFrom.current;
    enterFrom.current = 0;
    if (!el) return;
    el.style.transition = "";
    el.style.transform = "";
    if (!dir || reducedMotion() || typeof el.animate !== "function") return;
    el.animate([{ transform: `translateX(${dir * 28}%)`, opacity: 0.35 }, { transform: "translateX(0)", opacity: 1 }], {
      duration: 220,
      easing: "cubic-bezier(.2, .8, .2, 1)",
    });
  }, [active]);

  const go = (i: number, focus = false) => {
    if (i < 0 || i >= segments.length || i === active) return;
    haptic("select");
    enterFrom.current = i > active ? 1 : -1;
    segScroll.current[active] = window.scrollY;
    switched.current = true;
    setActive(i);
    const url = new URL(window.location.href);
    url.searchParams.set(PARAM, segments[i].id);
    // Con estado null, Next sincroniza su router con la URL nueva (con el suyo, __NA, no lo hace y la devuelve al
    // apartado anterior tras una acción del servidor).
    window.history.replaceState(null, "", url);
    if (focus) tabRefs.current[i]?.focus();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    const next = e.key === "ArrowRight" ? active + 1 : e.key === "ArrowLeft" ? active - 1 : e.key === "Home" ? 0 : e.key === "End" ? segments.length - 1 : null;
    if (next === null) return;
    e.preventDefault();
    go(Math.max(0, Math.min(segments.length - 1, next)), true);
  };

  // Deslizar: el contenido sigue al dedo y, al soltar, pasa al apartado de al lado o vuelve a su sitio. La transformación
  // va directa al elemento (sin renderizar en cada movimiento), para que vaya a 60 fps también en móviles modestos. Solo
  // mientras se arrastra: un transform fijo cambiaría dónde se colocan las hojas (position: fixed) de dentro.
  const setOffset = (px: number, animate: boolean) => {
    const el = track.current;
    if (!el) return;
    el.style.transition = animate ? "transform 200ms cubic-bezier(.2, .8, .2, 1)" : "none";
    el.style.transform = px ? `translateX(${px}px)` : "";
  };
  const onTouchStart = (e: React.TouchEvent) => {
    const t = e.touches[0];
    const target = e.target as Element;
    const ok = segments.length > 1 && e.touches.length === 1 && !target.closest?.(NO_SWIPE) && !(track.current && inHorizontalScroller(target, track.current));
    touch.current = ok ? { x: t.clientX, y: t.clientY, t: e.timeStamp, axis: null, dx: 0 } : null;
  };
  const onTouchMove = (e: React.TouchEvent) => {
    const s = touch.current;
    if (!s) return;
    if (e.touches.length !== 1) {
      touch.current = null;
      setOffset(0, true);
      return;
    }
    const t = e.touches[0];
    const dx = t.clientX - s.x;
    if (!s.axis) s.axis = swipeAxis(dx, t.clientY - s.y);
    if (s.axis !== "x") return;
    s.dx = dx;
    setOffset(swipeOffset(dx, active, segments.length), false);
  };
  const onTouchEnd = (e: React.TouchEvent) => {
    const s = touch.current;
    touch.current = null;
    if (!s || s.axis !== "x") return;
    const end = e.changedTouches[0];
    if (end) swallowClickAt(end.clientX, end.clientY);
    const dir = swipeResult({ dx: s.dx, dt: e.timeStamp - s.t, width: track.current?.clientWidth ?? window.innerWidth, index: active, count: segments.length });
    if (dir) go(active + dir);
    else setOffset(0, true);
  };
  const onTouchCancel = () => {
    touch.current = null;
    setOffset(0, true);
  };

  return (
    <div>
      <div ref={bar} role="tablist" aria-label={label} className="vz-seg" onKeyDown={onKeyDown}>
        {segments.map((s, i) => (
          <button
            key={s.id}
            ref={(el) => {
              tabRefs.current[i] = el;
            }}
            type="button"
            role="tab"
            id={`${baseId}-tab-${s.id}`}
            aria-selected={i === active}
            aria-controls={`${baseId}-panel-${s.id}`}
            tabIndex={i === active ? 0 : -1}
            data-wide={s.wide || undefined}
            data-small={s.small || undefined}
            className="vz-seg-tab"
            onClick={() => go(i)}
          >
            {s.label}
            {s.dot && (
              <>
                <span className="vz-seg-dot" aria-hidden="true" />
                <span className="sr-only"> (tienes algo por hacer)</span>
              </>
            )}
          </button>
        ))}
      </div>
      {/* pan-y: el navegador se queda el scroll vertical y deja el horizontal al gesto; overflow-x-clip: lo que se
          desplaza al arrastrar no saca una barra horizontal. */}
      <div className="min-h-[50vh] overflow-x-clip pt-4">
        <div
          ref={track}
          className="touch-pan-y"
          onTouchStart={onTouchStart}
          onTouchMove={onTouchMove}
          onTouchEnd={onTouchEnd}
          onTouchCancel={onTouchCancel}
        >
          {segments.map((s, i) => (
            <div key={s.id} role="tabpanel" id={`${baseId}-panel-${s.id}`} aria-labelledby={`${baseId}-tab-${s.id}`} hidden={i !== active}>
              {panels[i]}
            </div>
          ))}
        </div>
      </div>
      <p className="mt-6 text-center text-xs text-muted md:hidden" aria-hidden="true">Desliza para cambiar de apartado</p>
    </div>
  );
}
