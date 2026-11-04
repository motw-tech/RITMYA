"use client";
import { useEffect } from "react";

/**
 * Error dentro del admin «Plataforma» (#171, #269): se muestra dentro del menú, con reintento. Un fallo al leer
 * datos nunca se enseña como una lista vacía. En producción Next oculta el mensaje y deja el código (digest), que
 * queda en los logs del servidor con su contexto.
 */
export default function AdminError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error("[viralizamos] error en el admin", error.digest ?? "", error.message);
  }, [error]);
  const dev = process.env.NODE_ENV !== "production";
  return (
    <div role="alert" className="card mx-auto max-w-xl border-danger/40 text-center">
      <h1 className="font-display text-xl font-bold">No se han podido cargar los datos</h1>
      <p className="mt-2 text-sm text-muted">
        Ha fallado la lectura de la base de datos o de un servicio externo. No es que no haya nada: vuelve a intentarlo y, si sigue pasando, revisa la configuración (Bandeja → Configuración pendiente) o pásale el código a quien mantiene la plataforma.
      </p>
      {dev && error.message && <p className="mt-3 break-words rounded-lg bg-background px-3 py-2 text-left text-xs text-danger">{error.message}</p>}
      {error.digest && <p className="mt-2 text-xs text-muted">Código del error: {error.digest}</p>}
      <button type="button" className="btn-primary mt-5" onClick={() => reset()}>
        Reintentar
      </button>
    </div>
  );
}
