import Link from "next/link";
import { Logo } from "@/components/Logo";

export const metadata = { title: "Página no encontrada" };

/** 404 propio (#286): misma estética que la web pública y un camino de vuelta. */
export default function NotFound() {
  return (
    <main className="flex min-h-screen flex-1 flex-col items-center justify-center px-4 py-20 text-center">
      <Logo />
      <p className="font-display mt-10 text-6xl font-extrabold text-brand">404</p>
      <h1 className="font-display mt-3 text-2xl font-extrabold sm:text-3xl">Esta página no existe</h1>
      <p className="mt-2 max-w-md text-sm text-muted">Puede que el enlace esté mal escrito o que la página se haya movido. Vuelve al inicio o entra en tu panel.</p>
      <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
        <Link href="/" className="btn-primary">Ir al inicio</Link>
        <Link href="/app" className="btn-secondary">Mi panel</Link>
      </div>
    </main>
  );
}
