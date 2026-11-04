"use client";
import { useEffect, useRef, useState } from "react";

/** Vueltas completas antes de quedarse fija (WCAG 2.2.2: el movimiento automático se detiene solo). */
const ROUNDS = 3;

/**
 * Palabra o frase que rota cada pocos segundos. Es decorativa: el titular accesible (texto estable con todas las frases)
 * lo pinta el h1 aparte, así que aquí no hay aria-live. Se pausa con el ratón encima, se detiene tras unas vueltas
 * y respeta prefers-reduced-motion (se queda fija).
 * Todas las frases se pintan superpuestas en la misma celda (invisibles salvo la activa), de modo
 * que el bloque mide siempre lo que la frase más larga: nada de debajo se mueve al cambiar.
 */
export function RotatingWord({ words, interval = 2600, className = "" }: { words: string[]; interval?: number; className?: string }) {
  const [i, setI] = useState(0);
  const [fade, setFade] = useState(true);
  const paused = useRef(false);
  useEffect(() => {
    if (words.length < 2) return;
    if (typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let steps = 0;
    const t = setInterval(() => {
      if (paused.current) return;
      if (++steps > words.length * ROUNDS) {
        clearInterval(t);
        return;
      }
      setFade(false);
      setTimeout(() => {
        setI((n) => (n + 1) % words.length);
        setFade(true);
      }, 220);
    }, interval);
    return () => clearInterval(t);
  }, [words.length, interval]);
  return (
    <span className={`grid ${className}`} onMouseEnter={() => (paused.current = true)} onMouseLeave={() => (paused.current = false)}>
      {words.map((w, k) => (
        <span
          key={k}
          className={`col-start-1 row-start-1 transition-all duration-200 motion-reduce:transition-none ${k === i ? (fade ? "translate-y-0 opacity-100" : "-translate-y-1 opacity-0") : "pointer-events-none opacity-0"}`}
        >
          {w}{" "}
        </span>
      ))}
    </span>
  );
}
