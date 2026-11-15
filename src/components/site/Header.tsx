"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import type { LogoImage } from "@/components/Logo";
import { SiteLogo } from "@/components/site/SiteLogo";
import type { NavContent } from "@/lib/site-content";

/**
 * ¿Hay sesión? Se resuelve en el navegador (la sesión de Supabase vive en cookies del cliente), así el layout
 * público no lee cookies en el servidor y las páginas pueden servirse estáticas desde la caché. supabase-js solo se
 * descarga si hay cookie de sesión (sb-<ref>-auth-token, o partida en .0, .1… por @supabase/ssr): sin ella no hay sesión.
 */
const SESSION_COOKIE = /(?:^|;\s*)sb-[^=;]+-auth-token(?:\.\d+)?=[^;]/;

function useSignedIn() {
  const [signedIn, setSignedIn] = useState(false);
  useEffect(() => {
    if (!SESSION_COOKIE.test(document.cookie)) return;
    let alive = true;
    let unsubscribe: (() => void) | undefined;
    import("@/lib/supabase/client").then(({ createClient }) => {
      if (!alive) return;
      const supabase = createClient();
      supabase.auth.getSession().then(({ data }) => alive && setSignedIn(!!data.session));
      const { data } = supabase.auth.onAuthStateChange((_e, session) => alive && setSignedIn(!!session));
      unsubscribe = () => data.subscription.unsubscribe();
    });
    return () => {
      alive = false;
      unsubscribe?.();
    };
  }, []);
  return signedIn;
}

export function Header({ logo, nav }: { logo?: LogoImage; nav: NavContent }) {
  const pathname = usePathname();
  const signedIn = useSignedIn();
  // El menú móvil está abierto solo en la ruta en la que se abrió: al navegar se cierra solo.
  const [openAt, setOpenAt] = useState<string | null>(null);
  const open = openAt === pathname;

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpenAt(null);
        document.getElementById("menu-movil-boton")?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <header className="sticky top-0 z-40 border-b border-[var(--rule)] bg-[color-mix(in_srgb,var(--background)_82%,transparent)] backdrop-blur-md">
      <div className="mx-auto flex h-[72px] w-full max-w-[1240px] items-center justify-between gap-6 px-4 sm:px-8">
        <SiteLogo image={logo} />
        <nav className="hidden items-center gap-0.5 xl:flex" aria-label="Principal">
          {nav.header.map((n) => {
            const current = !n.href.includes("#") && pathname === n.href;
            return (
              <Link
                key={n.href + n.label}
                href={n.href}
                aria-current={current ? "page" : undefined}
                className={`whitespace-nowrap rounded-lg px-2.5 py-2 text-[15px] transition hover:text-foreground ${current ? "text-foreground underline decoration-brand decoration-2 underline-offset-[10px]" : "text-foreground/75"}`}
              >
                {n.label}
              </Link>
            );
          })}
        </nav>
        <div className="hidden shrink-0 items-center gap-2 xl:flex">
          {signedIn ? (
            <Link href="/app" className="btn-primary">
              Ir a mi panel
            </Link>
          ) : (
            <>
              <Link href="/entrar" className="btn-ghost">
                {nav.login_label}
              </Link>
              <Link href="/registro" className="btn-primary" title="Registro para creadores, artistas y sellos">
                {nav.signup_label}
              </Link>
            </>
          )}
        </div>
        <button
          id="menu-movil-boton"
          type="button"
          className="rounded-lg border border-[var(--rule)] p-2 xl:hidden"
          aria-label={open ? "Cerrar menú" : "Abrir menú"}
          aria-expanded={open}
          aria-controls="menu-movil"
          onClick={() => setOpenAt(open ? null : pathname)}
        >
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
            {open ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M4 8h16M4 16h16" />}
          </svg>
        </button>
      </div>
      <div id="menu-movil" hidden={!open} className="border-t border-[var(--rule)] bg-[var(--background)] px-4 pb-6 pt-2 max-h-[calc(100dvh-72px)] overflow-y-auto overscroll-contain xl:hidden">
        <nav className="flex flex-col" aria-label="Principal móvil">
          {nav.header.map((n, i) => (
            <Link key={n.href + n.label} href={n.href} onClick={() => setOpenAt(null)} className="flex items-baseline gap-4 border-b border-[var(--rule)] py-4 text-2xl font-semibold tracking-tight">
              <span className="r-mono text-xs text-brand-ink">{String(i + 1).padStart(2, "0")}</span>
              {n.label}
            </Link>
          ))}
          <div className="mt-5 grid grid-cols-2 gap-2">
            {signedIn ? (
              <Link href="/app" className="btn-primary col-span-2">
                Ir a mi panel
              </Link>
            ) : (
              <>
                <Link href="/entrar" className="btn-secondary">
                  {nav.login_label}
                </Link>
                <Link href="/registro" className="btn-primary">
                  {nav.signup_label}
                </Link>
              </>
            )}
          </div>
          {!signedIn && (
            <Link href="/contacto" onClick={() => setOpenAt(null)} className="mt-4 text-center text-sm text-muted hover:text-foreground">
              ¿Eres artista o sello? Habla con nosotros
            </Link>
          )}
        </nav>
      </div>
    </header>
  );
}
