import Link from "next/link";
import { Logo, type LogoImage } from "@/components/Logo";
import { CookiePrefsButton } from "@/components/site/CookieBanner";
import { SiteLink } from "@/components/site/ui";
import type { NavContent, NavLink } from "@/lib/site-content";

export function Footer({ logo, nav, siteName, corePages = [] }: { logo?: LogoImage; nav: NavContent; siteName: string; corePages?: NavLink[] }) {
  return (
    <footer className="mt-24 border-t border-border bg-surface">
      <div className={`mx-auto grid max-w-6xl gap-10 px-4 py-12 sm:px-6 ${corePages.length ? "md:grid-cols-5" : "md:grid-cols-4"}`}>
        <div className="md:col-span-2">
          <Logo image={logo} />
          {nav.footer_text && <p className="mt-3 max-w-sm text-sm text-muted">{nav.footer_text}</p>}
          {nav.footer_email && (
            <p className="mt-4 text-sm text-muted">
              <a className="hover:text-foreground" href={`mailto:${nav.footer_email}`}>
                {nav.footer_email}
              </a>
            </p>
          )}
          <Link href="/registro" className="btn-secondary mt-6 text-sm">
            Comenzar como creador
          </Link>
        </div>
        <div>
          <h2 className="text-sm font-semibold">{nav.footer_title || "Enlaces"}</h2>
          <ul className="mt-3 space-y-2 text-sm text-muted">
            {nav.footer.map((l) => (
              <li key={l.href + l.label}>
                <SiteLink className="hover:text-foreground" href={l.href}>
                  {l.label}
                </SiteLink>
              </li>
            ))}
          </ul>
        </div>
        {corePages.length > 0 && (
          <div>
            <h2 className="text-sm font-semibold">Plataforma</h2>
            <ul className="mt-3 space-y-2 text-sm text-muted">
              {corePages.map((l) => (
                <li key={l.href}>
                  <Link className="hover:text-foreground" href={l.href}>
                    {l.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}
        <div>
          <h2 className="text-sm font-semibold">Legal</h2>
          <ul className="mt-3 space-y-2 text-sm text-muted">
            <li><Link className="hover:text-foreground" href="/legal">Aviso legal</Link></li>
            <li><Link className="hover:text-foreground" href="/legal#privacidad">Privacidad</Link></li>
            <li><Link className="hover:text-foreground" href="/legal#cookies">Cookies</Link></li>
            <li><Link className="hover:text-foreground" href="/legal#terminos">Términos</Link></li>
            <li><CookiePrefsButton className="hover:text-foreground" /></li>
          </ul>
        </div>
      </div>
      <div className="border-t border-border">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-4 text-xs text-muted sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <span>© {new Date().getFullYear()} {siteName}. Hecho en Barcelona.</span>
          {nav.footer_claim && <span>{nav.footer_claim}</span>}
        </div>
      </div>
    </footer>
  );
}
