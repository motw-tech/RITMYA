"use client";
import { Icon } from "@/components/app/icons";

/** Vuelve a la pantalla de la que se viene (Cuenta, el acceso…); si se ha abierto directamente, al panel. */
export function BackButton() {
  return (
    <button
      type="button"
      onClick={() => (window.history.length > 1 ? window.history.back() : window.location.replace("/app"))}
      className="-ml-2 inline-flex min-h-11 items-center gap-1 rounded-full px-2 text-[15px] font-semibold"
    >
      <Icon name="arrow" size={18} className="rotate-180" /> Volver
    </button>
  );
}
