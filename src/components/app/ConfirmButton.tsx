"use client";
import { useEffect, useRef, useState } from "react";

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
    ? "fixed inset-x-4 bottom-[calc(1rem+var(--vz-tabbar,0px))] z-50 sm:absolute sm:inset-x-auto sm:bottom-auto sm:right-0 sm:top-full sm:z-30 sm:mt-1 sm:w-72 sm:max-w-[80vw] flex flex-wrap items-center gap-1.5 rounded-lg border border-warn/40 bg-surface p-3 text-left text-xs whitespace-normal shadow-lg"
    : "inline-flex w-full flex-wrap items-center gap-1.5 rounded-lg border border-warn/40 bg-warn/5 px-2 py-1.5 text-xs";
  const group = (
    <span role="group" aria-label="Confirmación" className={panel} onKeyDown={(e) => { if (e.key === "Escape") setArmed(false); }}>
      {/* Con poco sitio el texto ocupa toda la línea y los botones bajan debajo (no se estrecha en columna). */}
      <span className="min-w-[10rem] flex-1">{effect}</span>
      <button
        ref={confirmRef}
        type={onConfirm ? "button" : "submit"}
        name={onConfirm ? undefined : name}
        value={onConfirm ? undefined : value}
        formNoValidate={formNoValidate || undefined}
        className={`rounded-full px-3 py-1 font-semibold text-white ${danger ? "bg-danger" : "bg-foreground"} disabled:opacity-60`}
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
      <button type="button" className="btn-ghost px-2 text-xs" onClick={() => setArmed(false)}>
        No
      </button>
    </span>
  );
  if (!popover) return group;
  return (
    <span className={`relative inline-block ${/\bw-full\b/.test(className) ? "w-full" : ""}`}>
      <button type="button" className={`${className} ${danger ? "text-danger" : ""}`} aria-expanded="true" onClick={() => setArmed(false)}>
        {label}
      </button>
      {group}
    </span>
  );
}
