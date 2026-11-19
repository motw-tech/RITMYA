"use client";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

/**
 * Hoja que sube desde abajo (diseño de la app del 19/11/2026: saldo y menú). Diálogo modal: foco dentro, Escape o tocar
 * el fondo para cerrar, y se cierra sola al cambiar de página. `trigger` pinta el botón que la abre.
 */
export function BottomSheet({ label, trigger, children }: { label: string; trigger: (p: { open: () => void; expanded: boolean }) => React.ReactNode; children: React.ReactNode }) {
  const pathname = usePathname();
  const [openAt, setOpenAt] = useState<string | null>(null);
  const open = openAt === pathname;
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const el = panelRef.current;
    const focusables = () => Array.from(el?.querySelectorAll<HTMLElement>("a[href], button:not([disabled]), input, select, [tabindex]:not([tabindex='-1'])") ?? []);
    // El botón que la abrió (aún con el foco): se le devuelve al cerrar.
    const opener = document.activeElement as HTMLElement | null;
    el?.focus();
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") return setOpenAt(null);
      if (e.key !== "Tab") return;
      const f = focusables();
      if (!f.length) return;
      if (e.shiftKey && document.activeElement === f[0]) {
        e.preventDefault();
        f[f.length - 1].focus();
      } else if (!e.shiftKey && document.activeElement === f[f.length - 1]) {
        e.preventDefault();
        f[0].focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
      opener?.focus();
    };
  }, [open]);

  return (
    <>
      {trigger({
        open: () => setOpenAt(pathname),
        expanded: open,
      })}
      {open && createPortal(
        <div className="fixed inset-0 z-[80]">
          <button type="button" className="vz-sheet-scrim absolute inset-0" aria-label="Cerrar" tabIndex={-1} onClick={() => setOpenAt(null)} />
          <div ref={panelRef} role="dialog" aria-modal="true" aria-label={label} tabIndex={-1} className="vz-sheet absolute inset-x-0 bottom-0 mx-auto max-h-[88vh] max-w-lg overflow-y-auto rounded-t-[28px] bg-background px-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))] pt-3 outline-none">
            <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-foreground/15" aria-hidden="true" />
            {children}
          </div>
        </div>,
        // Dentro del panel (que lleva los colores de la app), fuera de la cabecera: su backdrop-blur rompería el fixed.
        document.querySelector(".vz-app") ?? document.body,
      )}
    </>
  );
}
