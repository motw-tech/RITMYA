"use client";
import { useEffect } from "react";

/**
 * Observa todos los elementos con [data-reveal] y les pone la clase "in" al entrar en pantalla
 * (y se la quita al salir, para que vuelvan a animarse al subir). Stagger con data-reveal-delay="ms".
 * Se monta una vez en el layout del sitio; funciona también con contenido que aparece después.
 */
export function RevealObserver() {
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      document.querySelectorAll<HTMLElement>("[data-reveal]").forEach((el) => el.classList.add("in"));
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          const el = e.target as HTMLElement;
          if (e.isIntersecting) el.classList.add("in");
          else if (e.boundingClientRect.top > 0) el.classList.remove("in"); // solo al salir por abajo
        }
      },
      { threshold: 0.12, rootMargin: "0px 0px -8% 0px" },
    );
    const watch = (root: ParentNode) =>
      root.querySelectorAll<HTMLElement>("[data-reveal]").forEach((el) => {
        const d = el.dataset.revealDelay;
        if (d) el.style.setProperty("--reveal-delay", `${d}ms`);
        io.observe(el);
      });
    watch(document);
    const mo = new MutationObserver((muts) => {
      for (const m of muts) m.addedNodes.forEach((n) => n instanceof HTMLElement && (n.matches("[data-reveal]") ? watch(n.parentNode ?? document) : watch(n)));
    });
    mo.observe(document.body, { childList: true, subtree: true });
    return () => {
      io.disconnect();
      mo.disconnect();
    };
  }, []);
  return null;
}
