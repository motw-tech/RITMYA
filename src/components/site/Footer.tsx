import Link from "next/link";
import type { LogoImage } from "@/components/Logo";
import { CookiePrefsButton } from "@/components/site/CookieBanner";
import { SiteLogo, Wordmark } from "@/components/site/SiteLogo";
import { Arrow, SiteLink } from "@/components/site/ui";
import type { NavContent, NavLink } from "@/lib/site-content";

function Col({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <h2 className="r-mono text-[11px] text-muted">{title}</h2>
      <ul className="mt-5 space-y-3 text-[15px] text-foreground/80">{children}</ul>
    </div>
  );
}

export function Footer({ logo, nav, siteName, corePages = [] }: { logo?: LogoImage; nav: NavContent; siteName: string; corePages?: NavLink[] }) {
  // Tiendas y redes de Ritmya (Admin → Web → Menú); solo las que tienen enlace.
  const outside = [
    ["App Store", nav.app_store_url],
    ["Google Play", nav.google_play_url],
    ["Instagram", nav.instagram_url],
    ["TikTok", nav.tiktok_url],
  ].filter(([, href]) => href) as [string, string][];
  return (
    <footer className="r-rule relative overflow-hidden">
      <div aria-hidden className="r-dots absolute inset-0 opacity-60 [mask-image:linear-gradient(to_top,black,transparent)]" />
      <div className="relative mx-auto w-full max-w-[1240px] px-4 pt-16 sm:px-8 sm:pt-20">
        <div className="grid gap-12 lg:grid-cols-12">
          <div className="lg:col-span-5">
            <SiteLogo image={logo} />
            {nav.footer_text && <p className="mt-6 max-w-sm text-base leading-relaxed text-muted">{nav.footer_text}</p>}
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/registro" className="btn-primary">
                Empezar a cobrar <Arrow />
              </Link>
              <Link href="/registro?tipo=artista" className="btn-secondary">
                Soy artista
              </Link>
            </div>
            {nav.footer_email && (
              <p className="r-mono mt-8 text-xs text-muted">
                <a className="hover:text-foreground" href={`mailto:${nav.footer_email}`}>
                  {nav.footer_email}
                </a>
              </p>
            )}
          </div>
          <div className="grid gap-10 sm:grid-cols-3 lg:col-span-7">
            <Col title={nav.footer_title || "Web"}>
              {nav.footer.map((l) => (
                <li key={l.href + l.label}>
                  <SiteLink className="hover:text-brand-ink" href={l.href}>
                    {l.label}
                  </SiteLink>
                </li>
              ))}
            </Col>
            {corePages.length > 0 && (
              <Col title="Plataforma">
                {corePages.map((l) => (
                  <li key={l.href}>
                    <Link className="hover:text-brand-ink" href={l.href}>
                      {l.label}
                    </Link>
                  </li>
                ))}
              </Col>
            )}
            {outside.length > 0 && (
              <Col title="Síguenos">
                {outside.map(([label, href]) => (
                  <li key={label}>
                    <a className="hover:text-brand-ink" href={href} target="_blank" rel="noopener noreferrer">
                      {label}
                    </a>
                  </li>
                ))}
              </Col>
            )}
            <Col title="Legal">
              <li><Link className="hover:text-brand-ink" href="/legal">Aviso legal</Link></li>
              <li><Link className="hover:text-brand-ink" href="/legal#privacidad">Privacidad</Link></li>
              <li><Link className="hover:text-brand-ink" href="/legal#cookies">Cookies</Link></li>
              <li><Link className="hover:text-brand-ink" href="/legal#terminos">Términos</Link></li>
              <li><CookiePrefsButton className="text-left hover:text-brand-ink" /></li>
            </Col>
          </div>
        </div>
        <p aria-hidden className="mt-20 select-none overflow-hidden whitespace-nowrap pb-4 text-[24vw] leading-[0.8] text-foreground/[0.07] lg:text-[17rem]">
          <Wordmark name={siteName} faint />
        </p>
        <div className="flex flex-col gap-2 border-t border-[var(--rule)] py-6 sm:flex-row sm:items-center sm:justify-between">
          <span className="r-mono text-[11px] text-muted">© {new Date().getFullYear()} {siteName} · Hecho en Barcelona</span>
          {nav.footer_claim && <span className="r-mono text-[11px] text-muted">{nav.footer_claim}</span>}
        </div>
      </div>
    </footer>
  );
}
