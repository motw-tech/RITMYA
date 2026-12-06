import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/auth";
import { getMyCreator } from "@/lib/creators";
import { getAuthContent, getAuthVideos, getHeroVideos, getTheme } from "@/lib/config";
import { AuthShell } from "@/app/(auth)/AuthShell";
import { signOut } from "@/app/(auth)/actions";
import { BirthDateForm } from "./BirthDateForm";

export const metadata: Metadata = { title: "Tu fecha de nacimiento" };

/**
 * Fecha de nacimiento pendiente (C3 de la auditoría de Joan, 06/12/2026): los creadores dados de alta antes del
 * 13/11/2026, por el admin o con una cuenta antigua no la tienen, y sin ella no se comprueba que tengan 18 años. Se pide
 * al entrar al panel, una vez, con el mismo fondo que el acceso.
 */
export default async function BirthDatePage() {
  const s = await requireRole("creator");
  const bundle = await getMyCreator(s.userId);
  if (!bundle || bundle.creator.review_status === "incomplete") redirect("/app/creador/onboarding");
  if (s.viewingAs || bundle.creator.birth_date) redirect("/app/creador");
  const [authVideos, heroVideos, theme, auth] = await Promise.all([getAuthVideos(), getHeroVideos(), getTheme(), getAuthContent()]);
  const videos = authVideos.length ? authVideos : heroVideos;
  return (
    <AuthShell videos={videos} logo={{ src: theme.logo_url, height: theme.logo_height, name: theme.site_name }} ageNote={auth.age_note} motion={false}>
      <div className="w-full max-w-md">
        <div className="vz-auth-card rounded-2xl border border-white/10 bg-[#141416]/95 p-6 text-white shadow-[0_30px_80px_rgba(0,0,0,.6)] backdrop-blur sm:p-8">
          <h1 className="font-display text-2xl font-extrabold uppercase tracking-tight">Tu fecha de nacimiento</h1>
          <p className="mt-2 text-sm text-white/70">Ritmya es solo para mayores de 18 años. Para seguir, dinos cuándo naciste: lo pedimos una vez y no lo ven los artistas.</p>
          <BirthDateForm />
        </div>
        <form action={signOut} className="mt-6 text-center">
          <button className="min-h-11 px-3 text-xs text-white/70 hover:text-white hover:underline">Cerrar sesión</button>
        </form>
      </div>
    </AuthShell>
  );
}
