"use client";
import { useState } from "react";
import { signOutEverywhere } from "@/app/(auth)/actions";
import { SubmitButton } from "./SubmitButton";

/**
 * «Cerrar sesión en todos los dispositivos» (#357), aparte del «Cerrar sesión» normal, que solo cierra este navegador.
 * Pide confirmar antes: también cierra la sesión aquí.
 */
export function SignOutEverywhere({ className = "btn-ghost text-xs" }: { className?: string }) {
  const [armed, setArmed] = useState(false);
  if (!armed) {
    return (
      <button type="button" className={className} onClick={() => setArmed(true)}>
        Cerrar sesión en todos los dispositivos
      </button>
    );
  }
  return (
    <form action={signOutEverywhere} className="space-y-2 rounded-lg border border-danger/40 bg-danger/10 p-3 text-sm" role="group" aria-label="Cerrar sesión en todos los dispositivos">
      <p>Cerraremos tu sesión en todos los navegadores y móviles donde hayas entrado, también en este. Tendrás que volver a entrar en cada uno.</p>
      <div className="flex flex-wrap gap-2">
        <SubmitButton className="btn-secondary text-xs text-danger" autoFocus pendingText="Cerrando…">
          Sí, cerrar todas
        </SubmitButton>
        <button type="button" className="btn-ghost text-xs" onClick={() => setArmed(false)}>
          Cancelar
        </button>
      </div>
    </form>
  );
}
