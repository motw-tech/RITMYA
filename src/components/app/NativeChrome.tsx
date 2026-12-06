"use client";
import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { hideSplash, setStatusBar } from "@/lib/native";

/**
 * Lo nativo que depende de la pantalla, dentro de la app (build 5+); en el navegador no hace nada.
 * - Quita la pantalla de arranque en cuanto la web ha pintado.
 * - Barra de estado: texto oscuro en las pantallas de fondo Papel (.vz-app y .vz-paper) y claro en las de fondo negro
 *   (Inicio y Crear cuenta de la app, acceso). Se mira después de cada cambio de página.
 */
export default function NativeChrome() {
  const pathname = usePathname();
  useEffect(() => {
    hideSplash();
  }, []);
  useEffect(() => {
    const id = requestAnimationFrame(() => setStatusBar(document.querySelector(".vz-app, .vz-paper") ? "light" : "dark"));
    return () => cancelAnimationFrame(id);
  }, [pathname]);
  return null;
}
