"use client";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";

/**
 * Hoja que sube desde abajo (diseño de la app del 19/11/2026: saldo y menú). Diálogo modal: foco dentro, Escape o tocar
 * el fondo para cerrar, y se cierra sola al cambiar de página. `trigger` pinta el botón que la abre. `initialOpen`: abierta
 * al entrar (un enlace con ?ampliar=1, por ejemplo). `children` puede ser una función que recibe `close`.
 */
const noop = () => () => {};

export function BottomSheet({ label, trigger, children, initialOpen = false }: { label: string; trigger: (p: { open: () => void; expanded: boolean }) => React.ReactNode; children: React.ReactNode | ((close: () => void) => React.ReactNode); initialOpen?: boolean }) {
  const pathname = usePathname();
  const [openAt, setOpenAt] = useState<string | null>(initialOpen ? pathname : null);
  // Con initialOpen, el servidor no tiene document para el portal: se pinta abierta solo ya en el navegador.
  const mounted = useSyncExternalStore(noop, () => true, () => false);
  const open = openAt === pathname && mounted;
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const el = panelRef.current;
    const focusables = () => Array.from(el?.querySelectorAll<HTMLElement>("a[href], button:not([disabled]), input:not([disabled]):not([type='hidden']), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex='-1'])") ?? []);
    // El botón que la abrió (aún con el foco): se le devuelve al cerrar.
    const opener = document.activeElement as HTMLElement | null;
    el?.focus();
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") return setOpenAt(null);
      if (e.key !== "Tab") return;
      const f = focusables();
      if (!f.length) {
        e.preventDefault();
        return;
      }
      // Con el foco en la propia hoja (al abrirla) o fuera de sus controles, Tab va al primero y Mayús+Tab al último
      // (auditoría 25/11/2026: Mayús+Tab nada más abrir sacaba el foco de la hoja).
      const i = f.indexOf(document.activeElement as HTMLElement);
      if (e.shiftKey && i <= 0) {
        e.preventDefault();
        f[f.length - 1].focus();
      } else if (!e.shiftKey && (i === -1 || i === f.length - 1)) {
        e.preventDefault();
        f[0].focus();
      }
    };
    // Si el foco acaba fuera (un clic, el lector de pantalla), vuelve a la hoja.
    const onFocusIn = (e: FocusEvent) => {
      if (el && e.target instanceof Node && !el.contains(e.target)) el.focus();
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("focusin", onFocusIn);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("focusin", onFocusIn);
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
            {typeof children === "function" ? children(() => setOpenAt(null)) : children}
          </div>
        </div>,
        // Dentro del panel (que lleva los colores de la app), fuera de la cabecera: su backdrop-blur rompería el fixed.
        document.querySelector(".vz-app") ?? document.body,
      )}
    </>
  );
}
