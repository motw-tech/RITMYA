"use client";
import Link from "next/link";
import { useEffect } from "react";

/**
 * Error dentro de los paneles (creador, artista, admin) (#286): con reintento y vuelta al panel.
 * Incluye el aviso de "modo vista" (solo lectura) que lanza requireRole al intentar una acción.
 */
export default function PanelError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error("[viralizamos] error en el panel", error.digest ?? "", error.message);
  }, [error]);
  const viewMode = error.message?.includes("modo vista");
  return (
    <div className="mx-auto flex min-h-[60vh] max-w-md flex-col items-center justify-center px-4 py-16 text-center">
      <h1 className="font-display text-2xl font-extrabold">{viewMode ? "Estás en modo vista" : "Algo ha fallado"}</h1>
      <p className="mt-2 text-sm text-muted">
        {viewMode ? "En modo vista solo puedes mirar: sal del modo vista para hacer cambios." : "No hemos podido cargar esta parte del panel. Vuelve a intentarlo; si sigue pasando, escríbenos y dinos el código de abajo."}
      </p>
      {error.digest && !viewMode && <p className="mt-2 text-xs text-muted">Código del error: {error.digest}</p>}
      <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
        <button type="button" className="btn-primary" onClick={() => reset()}>Reintentar</button>
        <Link href="/app" className="btn-secondary">Volver a mi panel</Link>
      </div>
    </div>
  );
}
