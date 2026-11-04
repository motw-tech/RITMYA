"use client";
import { useEffect, useRef } from "react";

/**
 * Vídeo de portada para listados (#258): no descarga nada hasta que la tarjeta está en pantalla, se pausa al
 * salir y no se anima con «reducir movimiento» (se queda el póster).
 */
export function LazyVideo({ src, poster, className = "" }: { src: string; poster?: string; className?: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const io = new IntersectionObserver(
      ([e]) => {
        if (e.isIntersecting) {
          if (!v.getAttribute("src")) v.src = src;
          v.play().catch(() => {});
        } else v.pause();
      },
      { rootMargin: "100px" },
    );
    io.observe(v);
    return () => io.disconnect();
  }, [src]);
  return <video ref={ref} poster={poster} className={className} muted loop playsInline preload="none" aria-hidden="true" />;
}
