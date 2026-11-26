import { AuthShell } from "./AuthShell";
import { getAuthContent, getAuthVideos, getHeroVideos, getTheme } from "@/lib/config";

export default async function AuthLayout({ children }: { children: React.ReactNode }) {
  const [authVideos, heroVideos, theme, auth] = await Promise.all([getAuthVideos(), getHeroVideos(), getTheme(), getAuthContent()]);
  const videos = authVideos.length ? authVideos : heroVideos;
  return (
    <AuthShell videos={videos} logo={{ src: theme.logo_url, height: theme.logo_height, name: theme.site_name }} ageNote={auth.age_note} paper={{ headline: auth.headline, highlight: auth.highlight }}>
      {children}
    </AuthShell>
  );
}
