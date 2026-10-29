"use client";
import { useEffect, useState } from "react";

/**
 * Palabra o frase que rota cada pocos segundos. Respeta prefers-reduced-motion (se queda fija).
 * Todas las frases se pintan superpuestas en la misma celda (invisibles salvo la activa), de modo
 * que el bloque mide siempre lo que la frase más larga: nada de debajo se mueve al cambiar.
 */
export function RotatingWord({ words, interval = 2600, className = "" }: { words: string[]; interval?: number; className?: string }) {
  const [i, setI] = useState(0);
  const [fade, setFade] = useState(true);
  useEffect(() => {
    if (words.length < 2) return;
    if (typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t = setInterval(() => {
      setFade(false);
      setTimeout(() => {
        setI((n) => (n + 1) % words.length);
        setFade(true);
      }, 220);
    }, interval);
    return () => clearInterval(t);
  }, [words.length, interval]);
  return (
    <span className={`grid ${className}`} aria-live="polite">
      {words.map((w, k) => (
        <span
          key={k}
          className={`col-start-1 row-start-1 transition-all duration-200 ${k === i ? (fade ? "translate-y-0 opacity-100" : "-translate-y-1 opacity-0") : "pointer-events-none opacity-0"}`}
          aria-hidden={k !== i}
        >
          {w}
        </span>
      ))}
    </span>
  );
}
