"use client";
import Link from "next/link";
import { useEffect } from "react";
import { Logo } from "@/components/Logo";

/** Error de servidor o de renderizado en la web pública (#286). El detalle queda en los logs (digest). */
export default function SiteError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error("[viralizamos] error de página", error.digest ?? "", error.message);
  }, [error]);
  return (
    <main className="flex min-h-screen flex-1 flex-col items-center justify-center px-4 py-20 text-center">
      <Logo />
      <h1 className="font-display mt-10 text-2xl font-extrabold sm:text-3xl">Algo ha fallado</h1>
      <p className="mt-2 max-w-md text-sm text-muted">No hemos podido cargar esta página. Vuelve a intentarlo en unos segundos; si sigue pasando, escríbenos a hola@viralizamos.es.</p>
      {error.digest && <p className="mt-2 text-xs text-muted">Código del error: {error.digest}</p>}
      <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
        <button type="button" className="btn-primary" onClick={() => reset()}>Reintentar</button>
        <Link href="/" className="btn-secondary">Ir al inicio</Link>
      </div>
    </main>
  );
}
