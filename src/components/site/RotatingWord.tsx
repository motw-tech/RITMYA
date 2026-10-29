"use client";
import { useEffect, useState } from "react";

/** Palabra o frase que rota cada pocos segundos. Respeta prefers-reduced-motion (se queda fija). */
export function RotatingWord({ words, interval = 2600, className = "" }: { words: string[]; interval?: number; className?: string }) {
  const [i, setI] = useState(0);
  const [fade, setFade] = useState(true);
  useEffect(() => {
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
    <span className={`inline-block transition-all duration-200 ${fade ? "translate-y-0 opacity-100" : "-translate-y-1 opacity-0"} ${className}`} aria-live="polite">
      {words[i]}
    </span>
  );
}
