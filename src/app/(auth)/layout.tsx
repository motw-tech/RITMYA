import { AuthShell } from "./AuthShell";
import { getAuthContent, getHeroVideos, getTheme } from "@/lib/config";

export default async function AuthLayout({ children }: { children: React.ReactNode }) {
  const [videos, theme, auth] = await Promise.all([getHeroVideos(), getTheme(), getAuthContent()]);
  return (
    <AuthShell videos={videos} logo={{ src: theme.logo_url, height: theme.logo_height, name: theme.site_name }} ageNote={auth.age_note}>
      {children}
    </AuthShell>
  );
}
