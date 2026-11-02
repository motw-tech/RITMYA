import { AuthShell } from "@/app/(auth)/AuthShell";
import { getAuthContent, getAuthVideos, getHeroVideos, getTheme } from "@/lib/config";

/** El onboarding va a pantalla completa, con el mismo fondo oscuro que el registro. */
export default async function OnboardingLayout({ children }: { children: React.ReactNode }) {
  const [authVideos, heroVideos, theme, auth] = await Promise.all([getAuthVideos(), getHeroVideos(), getTheme(), getAuthContent()]);
  const videos = authVideos.length ? authVideos : heroVideos;
  return (
    <AuthShell videos={videos} logo={{ src: theme.logo_url, height: theme.logo_height, name: theme.site_name }} ageNote={auth.age_note}>
      {children}
    </AuthShell>
  );
}
