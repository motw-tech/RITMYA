"use client";
import Link from "next/link";
import { useSyncExternalStore } from "react";
import { Notice } from "@/components/app/creator/ui";

/*
 * Aviso a los creadores dados de alta antes del 13/11/2026 sin ciudad, fecha de nacimiento o género. No bloquea nada:
 * se puede cerrar (vuelve en la siguiente sesión del navegador) y desaparece al rellenarlos en Mi cuenta.
 */

const KEY = "vz-demographics-dismissed";
const read = () => {
  try {
    return sessionStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
};
const subscribe = (cb: () => void) => {
  window.addEventListener("vz-demographics", cb);
  return () => window.removeEventListener("vz-demographics", cb);
};
const dismiss = () => {
  try {
    sessionStorage.setItem(KEY, "1");
  } catch {
    /* sin almacenamiento: se cierra solo en esta página */
  }
  window.dispatchEvent(new Event("vz-demographics"));
};

/** `href`: a dónde lleva «Completar». En la web, Mi cuenta (#datos, el formulario de perfil); en la app, la pantalla de perfil. */
export function DemographicsNotice({ href = "/app/creador/cuenta#datos" }: { href?: string } = {}) {
  const dismissed = useSyncExternalStore(subscribe, read, () => false);
  if (dismissed) return null;
  return (
    <div className="mb-6">
      <Notice
        tone="info"
        title="Completa tu ciudad, edad y género"
        action={
          <div className="flex items-center gap-2">
            {/* A11Y-01: objetivos táctiles de 44 px. */}
            <Link href={href} className="btn-primary min-h-11 text-xs">Completar</Link>
            <button type="button" className="vz-text-btn min-h-11 px-2 text-xs text-dim hover:text-foreground" onClick={dismiss}>Ahora no</button>
          </div>
        }
      >
        Las marcas y los eventos buscan creadores por ciudad y edad. Con estos datos te pueden llegar más campañas.
      </Notice>
    </div>
  );
}
