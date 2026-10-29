import { Header } from "@/components/site/Header";
import { Footer } from "@/components/site/Footer";
import { CookieBanner } from "@/components/site/CookieBanner";
import { RevealObserver } from "@/components/site/Reveal";
import { getSession } from "@/lib/auth";
import { getTheme } from "@/lib/config";

export default async function SiteLayout({ children }: { children: React.ReactNode }) {
  const [session, theme] = await Promise.all([getSession(), getTheme()]);
  const logo = { src: theme.logo_url, height: theme.logo_height, name: theme.site_name };
  return (
    <div data-site className="contents">
      <Header signedIn={!!session} logo={logo} />
      <main className="flex-1">{children}</main>
      <Footer logo={logo} />
      <CookieBanner />
      <RevealObserver />
    </div>
  );
}
