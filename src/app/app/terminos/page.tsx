import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { homeFor, requireSession } from "@/lib/auth";
import { safeNext } from "@/lib/safe-next";
import { termsPending } from "@/lib/terms";
import { getAuthContent, getAuthVideos, getHeroVideos, getTheme } from "@/lib/config";
import { AuthShell } from "@/app/(auth)/AuthShell";
import { TermsForm } from "./TermsForm";
import { signOut } from "@/app/(auth)/actions";
import { creatorAcceptsTermsInOnboarding } from "@/app/app/creador/onboarding/gate";

export const metadata: Metadata = { title: "Términos y privacidad" };

/**
 * Consentimiento pendiente: cuentas creadas con Google/Discord/Apple, por el admin o antes de guardar la aceptación,
 * o cuando cambia la versión de los términos. Se pide una vez y queda la fecha y la versión en el perfil. Los creadores
 * nuevos aún en el paso 1 del asistente los aceptan allí (ver creador/onboarding/gate.ts).
 * Con el mismo fondo y la misma tarjeta centrada que el acceso y el alta (antes, una tarjeta clara arriba a la izquierda).
 */
export default async function TerminosPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const s = await requireSession();
  const { next } = await searchParams;
  const dest = safeNext(next, homeFor(s.profile.role));
  if (s.viewingAs || s.profile.role === "admin" || !(await termsPending(s.profile.terms_version))) redirect(dest);
  // Creador nuevo (Apple, Google o Discord) aún en el paso 1 del alta: acepta los términos allí, sin esta pantalla aparte.
  if (await creatorAcceptsTermsInOnboarding(s)) redirect("/app/creador/onboarding");
  const [authVideos, heroVideos, theme, auth] = await Promise.all([getAuthVideos(), getHeroVideos(), getTheme(), getAuthContent()]);
  const videos = authVideos.length ? authVideos : heroVideos;
  return (
    <AuthShell videos={videos} logo={{ src: theme.logo_url, height: theme.logo_height, name: theme.site_name }} ageNote={auth.age_note} motion={false}>
      <div className="w-full max-w-md">
        <div className="vz-auth-card rounded-2xl border border-white/10 bg-[#141416]/95 p-6 text-white shadow-[0_30px_80px_rgba(0,0,0,.6)] backdrop-blur sm:p-8">
          <h1 className="font-display text-2xl font-extrabold uppercase tracking-tight">Antes de seguir</h1>
          <p className="mt-2 text-sm text-white/70">
            {s.profile.terms_accepted_at ? "Hemos actualizado los términos y la política de privacidad. Revísalos y acéptalos para seguir usando Ritmya." : "Para usar Ritmya necesitamos que aceptes los términos y la política de privacidad."}
          </p>
          <TermsForm next={dest} role={s.profile.role} />
        </div>
        <form action={signOut} className="mt-6 text-center">
          <button className="min-h-11 px-3 text-xs text-white/70 hover:text-white hover:underline">Cerrar sesión</button>
        </form>
      </div>
    </AuthShell>
  );
}
