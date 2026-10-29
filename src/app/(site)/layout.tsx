import { Header } from "@/components/site/Header";
import { Footer } from "@/components/site/Footer";
import { CookieBanner } from "@/components/site/CookieBanner";
import { RevealObserver } from "@/components/site/Reveal";
import { getSession } from "@/lib/auth";
import { getNav, getTheme } from "@/lib/config";

export default async function SiteLayout({ children }: { children: React.ReactNode }) {
  const [session, theme, nav] = await Promise.all([getSession(), getTheme(), getNav()]);
  const logo = { src: theme.logo_url, height: theme.logo_height, name: theme.site_name };
  return (
    <div data-site className="contents">
      <Header signedIn={!!session} logo={logo} nav={nav} />
      <main className="flex-1">{children}</main>
      <Footer logo={logo} nav={nav} />
      <CookieBanner />
      <RevealObserver />
    </div>
  );
}
