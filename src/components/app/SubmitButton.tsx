"use client";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { useFormStatus } from "react-dom";

/**
 * Botón de envío para formularios con `action` sin estado propio (cerrar sesión, volver al admin…): mientras la acción
 * corre se desactiva y, si se da `pendingText`, lo dice. Sin él, un segundo toque mandaba la acción otra vez y en la app
 * no se veía que algo estaba pasando (revisión de la app, 11/12/2026).
 */
export function SubmitButton({ children, pendingText, disabled, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { pendingText?: ReactNode }) {
  const { pending } = useFormStatus();
  return (
    <button {...rest} type="submit" disabled={pending || disabled} aria-busy={pending || undefined}>
      {pending && pendingText ? pendingText : children}
    </button>
  );
}
