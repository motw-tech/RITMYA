"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Logo, type LogoImage } from "@/components/Logo";
import type { NavContent } from "@/lib/config";
import { useSignedIn } from "@/lib/use-signed-in";


export function Header({ logo, nav }: { logo?: LogoImage; nav: NavContent }) {
  // Se decide en el navegador para que la web pública no lea cookies en el servidor (y pueda ser estática).
  const signedIn = useSignedIn();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  return (
    <header className="sticky top-0 z-40 border-b border-border/70 bg-background/85 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
        <Logo image={logo} />
        <nav className="hidden items-center gap-1 md:flex" aria-label="Principal">
          {nav.header.map((n) => (
            <Link
              key={n.href + n.label}
              href={n.href}
              className={`rounded-full px-3 py-1.5 text-sm font-semibold transition hover:bg-foreground/5 ${!n.href.includes("#") && pathname === n.href ? "text-brand" : "text-foreground"}`}
            >
              {n.label}
            </Link>
          ))}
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
              <Link href="/registro" className="btn-secondary">
                {nav.signup_label}
              </Link>
            </>
          )}
        </div>
        <button
          className="md:hidden rounded-lg p-2 hover:bg-foreground/5"
          aria-label="Abrir menú"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
        >
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            {open ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
          </svg>
        </button>
      </div>
      {open && (
        <div className="border-t border-border bg-background px-4 py-3 md:hidden">
          <nav className="flex flex-col gap-1" aria-label="Principal móvil">
            {nav.header.map((n) => (
              <Link key={n.href + n.label} href={n.href} onClick={() => setOpen(false)} className="rounded-lg px-3 py-2 text-sm font-medium hover:bg-foreground/5">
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
          </nav>
        </div>
      )}
    </header>
  );
}
