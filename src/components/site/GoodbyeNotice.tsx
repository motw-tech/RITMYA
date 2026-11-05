"use client";
import { useEffect, useState } from "react";

/**
 * Aviso en la portada tras borrar la cuenta (?adios=1, desde «Mi cuenta»). La portada es estática (ISR), así que el
 * parámetro se lee en el navegador y se quita de la URL para que no reaparezca al recargar o compartir el enlace.
 */
export function GoodbyeNotice() {
  const [show, setShow] = useState(false);

  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get("adios") !== "1") return;
    url.searchParams.delete("adios");
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
    // El timeout evita el setState síncrono en el efecto (igual que el aviso de cookies).
    const t = setTimeout(() => setShow(true), 0);
    return () => clearTimeout(t);
  }, []);

  if (!show) return null;
  return (
    <div className="bg-foreground px-4 py-2 text-center text-xs text-white" role="status">
      Hemos borrado tu cuenta. Si te quedaba saldo por cobrar, escríbenos a{" "}
      <a href="mailto:hola@viralizamos.es" className="font-semibold underline">hola@viralizamos.es</a>.{" "}
      <button type="button" className="ml-1 font-semibold underline" onClick={() => setShow(false)}>
        Cerrar
      </button>
    </div>
  );
}
