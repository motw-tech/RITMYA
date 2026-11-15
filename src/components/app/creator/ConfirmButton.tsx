"use client";
import { useState } from "react";

/**
 * Botón de texto para acciones destructivas con confirmación en línea (#111, #121, #128): el primer toque explica
 * el efecto y pide confirmar; nunca actúa con un solo toque. Área táctil mínima de 24 px.
 */
export function ConfirmButton({
  label,
  question,
  confirmLabel,
  onConfirm,
  pending,
  className = "text-dim hover:text-danger",
}: {
  label: string;
  question: string;
  confirmLabel: string;
  onConfirm: () => void;
  pending?: boolean;
  className?: string;
}) {
  const [armed, setArmed] = useState(false);
  if (!armed) {
    return (
      <button type="button" className={`vz-text-btn text-xs ${className}`} disabled={pending} onClick={() => setArmed(true)}>
        {label}
      </button>
    );
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-2 text-xs" role="group" aria-label={question}>
      <span className="text-subtle">{question}</span>
      <button type="button" className="vz-text-btn font-semibold text-danger disabled:opacity-50" disabled={pending} onClick={onConfirm} autoFocus>
        {pending ? "…" : confirmLabel}
      </button>
      <button type="button" className="vz-text-btn text-dim hover:text-foreground" onClick={() => setArmed(false)}>
        No
      </button>
    </span>
  );
}
