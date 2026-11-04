"use client";
import { useState, type ReactNode } from "react";

/**
 * Envoltorio de la marquesina con botón de pausa (WCAG 2.2.2). También se pausa con el ratón encima
 * y cuando algo de dentro tiene el foco (CSS en globals.css). Con movimiento reducido no se mueve y no hace falta botón.
 */
export function MarqueePause({ children, className = "" }: { children: ReactNode; className?: string }) {
  const [paused, setPaused] = useState(false);
  return (
    <div className={`vz-marquee-wrap relative ${className}`} data-paused={paused}>
      {children}
      <div className="mt-4 flex justify-center motion-reduce:hidden">
        <button type="button" onClick={() => setPaused((p) => !p)} aria-pressed={paused} className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium text-muted transition hover:bg-foreground/5 hover:text-foreground">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
            {paused ? <path d="M7 4l13 8-13 8z" /> : <path d="M6 4h4v16H6zM14 4h4v16h-4z" />}
          </svg>
          {paused ? "Reanudar carrusel" : "Pausar carrusel"}
        </button>
      </div>
    </div>
  );
}
