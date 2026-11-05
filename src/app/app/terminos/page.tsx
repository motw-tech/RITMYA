import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { homeFor, requireSession } from "@/lib/auth";
import { safeNext } from "@/lib/safe-next";
import { termsPending } from "@/lib/terms";
import { TermsForm } from "./TermsForm";
import { signOut } from "@/app/(auth)/actions";

export const metadata: Metadata = { title: "Términos y privacidad" };

/**
 * Consentimiento pendiente: cuentas creadas con Google/Discord, por el admin o antes de guardar la aceptación,
 * o cuando cambia la versión de los términos. Se pide una vez y queda la fecha y la versión en el perfil.
 */
export default async function TerminosPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const s = await requireSession();
  const { next } = await searchParams;
  const dest = safeNext(next, homeFor(s.profile.role));
  if (s.viewingAs || s.profile.role === "admin" || !(await termsPending(s.profile.terms_version))) redirect(dest);
  return (
    <div className="mx-auto max-w-md px-4 py-20">
      <div className="card">
        <h1 className="text-2xl font-bold">Antes de seguir</h1>
        <p className="mt-2 text-sm text-muted">
          {s.profile.terms_accepted_at ? "Hemos actualizado los términos y la política de privacidad. Revísalos y acéptalos para seguir usando Viralizamos." : "Para usar Viralizamos necesitamos que aceptes los términos y la política de privacidad."}
        </p>
        <TermsForm next={dest} role={s.profile.role} />
      </div>
      <form action={signOut} className="mt-4 text-center">
        <button className="text-xs text-muted hover:underline">Cerrar sesión</button>
      </form>
    </div>
  );
}
