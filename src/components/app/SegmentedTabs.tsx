"use client";
import { useEffect, useId, useRef, useState } from "react";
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

/** Lo que no cuenta como deslizar para cambiar de apartado: un gesto que empieza sobre un botón, campo o barra. */
const NO_SWIPE = "a, button, input, select, textarea, label, summary, [role='slider'], [data-no-swipe]";
const PARAM = "apartado";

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
  const touch = useRef<{ x: number; y: number } | null>(null);

  // Al volver atrás/adelante en el historial, el apartado sigue a la URL.
  useEffect(() => {
    const onPop = () => {
      const i = segments.findIndex((s) => s.id === new URLSearchParams(window.location.search).get(PARAM));
      setActive(i >= 0 ? i : 0);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [segments]);

  const go = (i: number, focus = false) => {
    if (i < 0 || i >= segments.length || i === active) return;
    haptic("select");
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

  const onTouchStart = (e: React.TouchEvent) => {
    const t = e.touches[0];
    touch.current = e.touches.length === 1 && !(e.target as Element).closest?.(NO_SWIPE) ? { x: t.clientX, y: t.clientY } : null;
  };
  const onTouchEnd = (e: React.TouchEvent) => {
    const start = touch.current;
    touch.current = null;
    if (!start) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    // Horizontal claro (no un scroll torcido) y de al menos 60 px.
    if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    go(dx < 0 ? active + 1 : active - 1);
  };

  return (
    <div>
      <div role="tablist" aria-label={label} className="vz-seg" onKeyDown={onKeyDown}>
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
      <div className="min-h-[50vh] pt-4" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
        {segments.map((s, i) => (
          <div key={s.id} role="tabpanel" id={`${baseId}-panel-${s.id}`} aria-labelledby={`${baseId}-tab-${s.id}`} hidden={i !== active}>
            {panels[i]}
          </div>
        ))}
      </div>
      <p className="mt-6 text-center text-xs text-muted md:hidden" aria-hidden="true">Desliza para cambiar de apartado</p>
    </div>
  );
}
