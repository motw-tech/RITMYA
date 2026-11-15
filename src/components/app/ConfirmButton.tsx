"use client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

/**
 * Botón con confirmación en dos pasos (#186): el primer clic muestra qué va a pasar y solo el segundo ejecuta.
 * - Dentro de un <form>: el botón de confirmar es un submit con `name`/`value` (como los botones normales).
 * - Fuera de un formulario: pasa `onConfirm`.
 */
export function ConfirmButton({
  label,
  effect,
  confirmLabel,
  name,
  value,
  onConfirm,
  className = "btn-secondary text-xs",
  danger = false,
  disabled = false,
  pending = false,
  formNoValidate = false,
  popover = false,
}: {
  label: React.ReactNode;
  /** Qué va a pasar (importe, destinatario, qué se borra…). */
  effect: React.ReactNode;
  confirmLabel?: string;
  name?: string;
  value?: string;
  onConfirm?: () => void;
  className?: string;
  danger?: boolean;
  disabled?: boolean;
  pending?: boolean;
  /** Enviar sin las validaciones HTML del formulario (p. ej. «Rechazar» no necesita la nota obligatoria de «Pedir cambios»). */
  formNoValidate?: boolean;
  /** En tablas: la confirmación sale en una capa flotante y no descuadra la fila (#185). */
  popover?: boolean;
}) {
  const [armed, setArmed] = useState(false);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const anchorRef = useRef<HTMLSpanElement>(null);
  const groupRef = useRef<HTMLSpanElement>(null);
  // Capa flotante (popover) en pantallas ≥ 640 px: posición fija junto al botón, para que no la recorte el
  // overflow de una tabla; si no cabe debajo, sale encima. En el móvil es una hoja fija abajo (solo con clases).
  const [pos, setPos] = useState<React.CSSProperties | undefined>(undefined);
  useLayoutEffect(() => {
    if (!armed || !popover) return;
    const place = () => {
      const a = anchorRef.current, g = groupRef.current;
      if (!a || !g || !window.matchMedia("(min-width: 640px)").matches) return setPos(undefined);
      const r = a.getBoundingClientRect();
      const h = g.offsetHeight;
      const below = r.bottom + 4 + h <= window.innerHeight - 8;
      setPos({ top: below ? r.bottom + 4 : Math.max(8, r.top - 4 - h), right: Math.max(8, window.innerWidth - r.right) });
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [armed, popover]);
  const wasPending = useRef(false);
  useEffect(() => {
    if (armed) confirmRef.current?.focus();
  }, [armed]);
  // Al terminar el envío, vuelve al botón inicial (el resultado lo muestra el formulario).
  useEffect(() => {
    if (wasPending.current && !pending) setArmed(false);
    wasPending.current = pending;
  }, [pending]);
  if (!armed) {
    return (
      <button type="button" className={`${className} ${danger ? "text-danger" : ""}`} disabled={disabled || pending} onClick={() => setArmed(true)}>
        {label}
      </button>
    );
  }
  const panel = popover
    ? "fixed inset-x-4 bottom-[calc(1rem+var(--vz-tabbar,0px))] z-50 sm:inset-x-auto sm:bottom-auto sm:w-72 sm:max-w-[80vw] flex flex-wrap items-center gap-1.5 rounded-lg border border-warn/40 bg-surface p-3 text-left text-xs whitespace-normal shadow-lg"
    : "inline-flex w-full flex-wrap items-center gap-1.5 rounded-lg border border-warn/40 bg-warn/5 px-2 py-1.5 text-xs";
  const group = (
    <span ref={groupRef} style={popover ? pos : undefined} role="group" aria-label="Confirmación" className={panel} onKeyDown={(e) => { if (e.key === "Escape") setArmed(false); }}>
      {/* Con poco sitio el texto ocupa toda la línea y los botones bajan debajo (no se estrecha en columna). */}
      <span className="min-w-[10rem] flex-1">{effect}</span>
      <button
        ref={confirmRef}
        type={onConfirm ? "button" : "submit"}
        name={onConfirm ? undefined : name}
        value={onConfirm ? undefined : value}
        formNoValidate={formNoValidate || undefined}
        className={`inline-flex min-h-10 items-center rounded-full px-3 py-1 font-semibold text-white sm:min-h-0 ${danger ? "bg-danger" : "bg-foreground"} disabled:opacity-60`}
        disabled={pending}
        onClick={() => {
          if (onConfirm) {
            onConfirm();
            setArmed(false);
          }
        }}
      >
        {pending ? "…" : confirmLabel ?? "Sí, confirmar"}
      </button>
      <button type="button" className="btn-ghost min-h-10 px-2 text-xs sm:min-h-0" onClick={() => setArmed(false)}>
        No
      </button>
    </span>
  );
  if (!popover) return group;
  return (
    <span ref={anchorRef} className={`relative inline-block ${/\bw-full\b/.test(className) ? "w-full" : ""}`}>
      <button type="button" className={`${className} ${danger ? "text-danger" : ""}`} aria-expanded="true" onClick={() => setArmed(false)}>
        {label}
      </button>
      {group}
    </span>
  );
}
