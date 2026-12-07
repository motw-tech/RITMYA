import Link from "next/link";
import { draftMode } from "next/headers";
import { Header } from "@/components/site/Header";
import { Footer } from "@/components/site/Footer";
import { CookieBanner } from "@/components/site/CookieBanner";
import { RevealObserver } from "@/components/site/Reveal";
import { canPreviewDrafts, getCases, getFaq, getNav, getShowcase, getSteps, getStories, getTheme } from "@/lib/config";
import { filterNav, missingCorePages, unavailableTargets } from "@/lib/site-nav";
import { jsonLd } from "@/lib/seo";
import { absoluteUrl, siteUrl } from "@/lib/site-url";

/*
  Web pública estática con revalidación (ISR): el layout no lee la sesión ni cookies (el botón "Ir a mi panel"
  se resuelve en el navegador, ver Header) y la configuración sale de la caché de datos, que el editor invalida al guardar.
*/
export const revalidate = 3600;

export default async function SiteLayout({ children }: { children: React.ReactNode }) {
  const [theme, nav, showcase, steps, stories, faq, cases, draft] = await Promise.all([getTheme(), getNav(), getShowcase(), getSteps(), getStories(), getFaq(), getCases(), draftMode()]);
  // El aviso solo si de verdad se ven borradores (admin con sesión): con la cookie de vista previa pero la sesión caducada
  // la página es la publicada y el aviso confundía.
  const showDraftBanner = draft.isEnabled && (await canPreviewDrafts());
  const logo = { src: theme.logo_url, height: theme.logo_height, name: theme.site_name };
  // Enlaces a secciones ocultas o vacías fuera del menú: nunca hay anclas rotas.
  const menu = filterNav(nav, unavailableTargets({ showcase, steps, stories, faq, cases }));
  const sameAs = [nav.instagram_url, nav.tiktok_url, nav.app_store_url, nav.google_play_url].filter(Boolean);
  const org = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        "@id": `${siteUrl()}/#organizacion`,
        name: theme.site_name,
        url: siteUrl(),
        logo: theme.logo_url || absoluteUrl("/apple-touch-icon.png"),
        ...(nav.footer_email ? { email: nav.footer_email } : {}),
        ...(nav.contact_phone ? { telephone: nav.contact_phone } : {}),
        // Perfiles y tiendas de Ritmya (Admin → Web → Menú) para los buscadores.
        ...(sameAs.length ? { sameAs } : {}),
      },
      { "@type": "WebSite", "@id": `${siteUrl()}/#web`, name: theme.site_name, url: siteUrl(), inLanguage: "es-ES", publisher: { "@id": `${siteUrl()}/#organizacion` } },
    ],
  };
  return (
    <div data-site className="contents">
      <a href="#contenido" className="sr-only z-[60] rounded-full bg-foreground px-4 py-2 text-sm font-semibold text-white focus:not-sr-only focus:fixed focus:left-4 focus:top-3">
        Saltar al contenido
      </a>
      <CookieBanner />
      {showDraftBanner && (
        <div className="bg-foreground px-4 py-2 text-center text-xs text-white" role="status">
          Vista previa con borradores sin publicar.{" "}
          <Link href="/api/vista-previa?salir=1" prefetch={false} className="font-semibold underline">
            Salir de la vista previa
          </Link>
        </div>
      )}
      <Header logo={logo} nav={menu} />
      <main id="contenido" tabIndex={-1} className="flex-1 focus:outline-none">
        {children}
      </main>
      <Footer logo={logo} nav={menu} siteName={theme.site_name} corePages={missingCorePages(menu)} />
      <RevealObserver />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(org) }} />
    </div>
  );
}
