"use client";
import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { cssColorToHex, hideSplash, INK, PAPER, setStatusBar } from "@/lib/native";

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
    const id = requestAnimationFrame(() => {
      const light = document.querySelector(".vz-app, .vz-paper") !== null;
      const page = light ? PAPER : INK;
      // Android 15+ (de borde a borde): detrás de la barra de estado, el color de la pantalla; detrás de la de gestos,
      // el de la barra de pestañas de la app si la hay (blanca, sobre el Papel).
      const tabBar = document.querySelector('.vz-app nav[aria-label="Navegación principal"]');
      const bottom = (tabBar && cssColorToHex(getComputedStyle(tabBar).backgroundColor)) || page;
      setStatusBar(light ? "light" : "dark", { top: page, bottom });
    });
    return () => cancelAnimationFrame(id);
  }, [pathname]);
  return null;
}
