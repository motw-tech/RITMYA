"use client";
import { useEffect } from "react";
import "./globals.css";

/** Fallo del layout raíz (#286): sustituye a todo el documento, así que lleva su propio <html>. */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error("[viralizamos] error global", error.digest ?? "", error.message);
  }, [error]);
  return (
    <html lang="es" className="h-full antialiased">
      <body className="flex min-h-full flex-col">
        <main className="flex min-h-screen flex-1 flex-col items-center justify-center px-4 py-20 text-center">
          <p className="font-display text-3xl font-extrabold">Viralizamos</p>
          <h1 className="font-display mt-8 text-2xl font-extrabold">Algo ha fallado</h1>
          <p className="mt-2 max-w-md text-sm text-muted">La página no ha podido cargarse. Vuelve a intentarlo en unos segundos; si sigue pasando, escríbenos a hola@viralizamos.es.</p>
          {error.digest && <p className="mt-2 text-xs text-muted">Código del error: {error.digest}</p>}
          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <button type="button" className="btn-primary" onClick={() => reset()}>Reintentar</button>
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a href="/" className="btn-secondary">Ir al inicio</a>
          </div>
        </main>
      </body>
    </html>
  );
}
