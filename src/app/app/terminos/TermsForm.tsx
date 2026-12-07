"use client";
import Link from "next/link";
import { useActionState, useEffect } from "react";
import { acceptTerms, type AuthState } from "@/app/(auth)/actions";

export function TermsForm({ next, role }: { next: string; role?: string }) {
  const [state, action, pending] = useActionState(acceptTerms, {} as AuthState);
  // Navegación completa (no router.push): petición nueva, sin la sesión cacheada de la acción ni la redirección
  // a /app/terminos que el router del cliente pueda tener guardada para el destino (#421).
  useEffect(() => {
    if (state.redirectTo) window.location.replace(state.redirectTo);
  }, [state.redirectTo]);
  const leaving = pending || !!state.redirectTo;
  return (
    <form action={action} className="mt-5 space-y-4">
      <input type="hidden" name="next" value={next} />
      <label className="flex items-start gap-3 text-sm text-white/85">
        <input type="checkbox" name="consent" required className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--brand)]" />
        <span>
          Acepto los{" "}
          <Link href={role === "artist" ? "/legal#terminos-artistas" : "/legal#terminos"} className="underline" target="_blank">
            términos
          </Link>{" "}
          y la{" "}
          <Link href="/legal#privacidad" className="underline" target="_blank">
            política de privacidad
          </Link>
          .
        </span>
      </label>
      {/* +18 (C3 de la auditoría de Joan): quien entra con Apple, Google o Discord, o lo da de alta el admin, no lo
          confirmaba en ningún sitio. */}
      <label className="flex items-start gap-3 text-sm text-white/85">
        <input type="checkbox" name="adult" required className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--brand)]" />
        <span>Tengo 18 años o más.</span>
      </label>
      {state.error && (
        <p role="alert" className="text-sm text-[#ff9a86]">
          {state.error}
        </p>
      )}
      <button className="vz-auth-primary" disabled={leaving}>
        {leaving ? "Guardando…" : "Aceptar y continuar"}
      </button>
    </form>
  );
}
