import { AuthShell } from "@/app/(auth)/AuthShell";
import { LegalFooter } from "@/app/(auth)/LegalFooter";
import { getAuthContent, getAuthVideos, getHeroVideos, getTheme } from "@/lib/config";
import { getSession } from "@/lib/auth";
import { stopViewAs } from "@/lib/view-as";
import { signOut } from "@/app/(auth)/actions";
import { Suspense } from "react";
import { ReadOnlyNotice } from "@/components/app/ReadOnlyNotice";
import { isAppRequest } from "@/lib/in-app";
import "@/app/(auth)/auth-theme.css";

/**
 * El onboarding va a pantalla completa. En la app de iOS, con el mismo fondo oscuro que el registro (AuthShell). En la
 * web, el estilo claro «Papel» del diseño web del creador (págs. 2–3): la barra superior con el logo y los pasos la
 * pinta el asistente (Wizard), que sabe en qué paso está.
 */
export default async function OnboardingLayout({ children }: { children: React.ReactNode }) {
  const [authVideos, heroVideos, theme, auth, session, inApp] = await Promise.all([getAuthVideos(), getHeroVideos(), getTheme(), getAuthContent(), getSession(), isAppRequest()]);
  const videos = authVideos.length ? authVideos : heroVideos;
  const viewBanner = session?.viewingAs && (
    <div className="relative z-20 flex flex-wrap items-center justify-center gap-3 bg-brand px-4 py-2 text-center text-xs font-semibold text-on-brand">
      Modo vista: estás viendo el asistente como <strong>{session.profile.full_name ?? session.email}</strong> (solo lectura).
      <form action={stopViewAs}><button className="rounded-full bg-white/20 px-3 py-1 hover:bg-white/30">Volver al admin</button></form>
    </div>
  );
  const readOnly = session?.viewingAs && (
    <Suspense>
      <ReadOnlyNotice />
    </Suspense>
  );

  if (!inApp) {
    return (
      <div className="vz-auth-paper flex min-h-dvh flex-col">
        {viewBanner}
        <div className="flex flex-1 flex-col">{children}</div>
        {!session?.viewingAs && (
          <form action={signOut} className="pb-4 text-center">
            <button className="min-h-11 px-3 text-xs font-semibold text-[#5b6478] hover:text-[#14213d] hover:underline">Cerrar sesión</button>
          </form>
        )}
        <LegalFooter ageNote={auth.age_note} />
        {readOnly}
      </div>
    );
  }

  return (
    <>
      {viewBanner}
      {/* En el asistente no se reproducen vídeos de fondo: solo las portadas. */}
      <AuthShell videos={videos} logo={{ src: theme.logo_url, height: theme.logo_height, name: theme.site_name }} ageNote={auth.age_note} motion={false}>
        {/* Tarjeta y «Cerrar sesión» uno debajo del otro, a todo el ancho en móvil (antes iban en fila y en móvil la
            tarjeta se estrechaba y el enlace quedaba flotando a la derecha). */}
        <div className="w-full max-w-xl">
          {children}
          {!session?.viewingAs && (
            <form action={signOut} className="mt-6 text-center">
              <button className="min-h-11 px-3 text-xs text-white/70 hover:text-white hover:underline">Cerrar sesión</button>
            </form>
          )}
        </div>
      </AuthShell>
      {readOnly}
    </>
  );
}
