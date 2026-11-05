"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Logo, type LogoImage } from "@/components/Logo";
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
    <header className="sticky top-0 z-40 border-b border-border/70 bg-background/85 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
        <Logo image={logo} />
        <nav className="hidden items-center gap-1 md:flex" aria-label="Principal">
          {nav.header.map((n) => {
            const current = !n.href.includes("#") && pathname === n.href;
            return (
              <Link
                key={n.href + n.label}
                href={n.href}
                aria-current={current ? "page" : undefined}
                className={`rounded-full px-3 py-1.5 text-sm font-semibold transition hover:bg-foreground/5 ${current ? "text-brand-ink" : "text-foreground"}`}
              >
                {n.label}
              </Link>
            );
          })}
        </nav>
        <div className="hidden items-center gap-2 md:flex">
          {signedIn ? (
            <Link href="/app" className="btn-primary">
              Ir a mi panel
            </Link>
          ) : (
            <>
              <Link href="/entrar" className="btn-ghost">
                {nav.login_label}
              </Link>
              <Link href="/registro" className="btn-secondary" title="Registro para creadores de contenido">
                {nav.signup_label}
              </Link>
            </>
          )}
        </div>
        <button
          id="menu-movil-boton"
          type="button"
          className="md:hidden rounded-lg p-2 hover:bg-foreground/5"
          aria-label={open ? "Cerrar menú" : "Abrir menú"}
          aria-expanded={open}
          aria-controls="menu-movil"
          onClick={() => setOpenAt(open ? null : pathname)}
        >
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
            {open ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
          </svg>
        </button>
      </div>
      <div id="menu-movil" hidden={!open} className="border-t border-border bg-background px-4 py-3 md:hidden">
        <nav className="flex flex-col gap-1" aria-label="Principal móvil">
          {nav.header.map((n) => (
            <Link key={n.href + n.label} href={n.href} onClick={() => setOpenAt(null)} className="rounded-lg px-3 py-2 text-sm font-medium hover:bg-foreground/5">
              {n.label}
            </Link>
          ))}
          <div className="mt-2 flex gap-2">
            {signedIn ? (
              <Link href="/app" className="btn-primary flex-1">
                Ir a mi panel
              </Link>
            ) : (
              <>
                <Link href="/entrar" className="btn-primary flex-1">
                  {nav.login_label}
                </Link>
                <Link href="/registro" className="btn-secondary flex-1">
                  {nav.signup_label}
                </Link>
              </>
            )}
          </div>
          {!signedIn && (
            <Link href="/contacto" onClick={() => setOpenAt(null)} className="mt-1 rounded-lg px-3 py-2 text-center text-sm text-muted hover:text-foreground">
              ¿Eres artista o sello? Habla con nosotros
            </Link>
          )}
        </nav>
      </div>
    </header>
  );
}
