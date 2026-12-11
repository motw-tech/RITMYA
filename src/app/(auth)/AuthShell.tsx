import Link from "next/link";
import { Logo, type LogoImage } from "@/components/Logo";
import type { HeroVideoItem } from "@/lib/config";
import { isAppRequest } from "@/lib/in-app";
import { FloatingCards } from "./FloatingCards";
import { PaperAuthShell } from "./PaperAuthShell";

/**
 * Fondo oscuro con tarjetas flotantes de la pantalla de acceso (y del onboarding).
 * `motion={false}`: sin vídeos, solo portadas (el onboarding no reproduce nada de fondo).
 * Dentro de la app de iOS no hay «Volver a la web» y el logo lleva al panel (/app; sin sesión, a /entrar), no a la web
 * pública. Los enlaces legales se quedan.
 * `paper`: en la web (fuera de la app), la pantalla partida clara del diseño web del creador (PaperAuthShell); la usa el
 * acceso (layout de (auth)). Sin `paper` (términos pendientes) y siempre en la app, el fondo oscuro de siempre.
 */
export async function AuthShell({ children, videos, logo, ageNote, motion = true, paper }: { children: React.ReactNode; videos: HeroVideoItem[]; logo?: LogoImage; ageNote?: string; motion?: boolean; paper?: { headline?: string; highlight?: string } }) {
  const inApp = await isAppRequest();
  const legal = inApp ? "/app/legal" : "/legal";
  if (paper && !inApp) {
    return (
      <PaperAuthShell logo={logo} ageNote={ageNote} headline={paper.headline} highlight={paper.highlight}>
        {children}
      </PaperAuthShell>
    );
  }
  return (
    <div className="vz-auth relative flex min-h-dvh flex-col overflow-hidden">
      <div className="vz-auth-dots absolute inset-0" aria-hidden />
      <div className="vz-auth-glow absolute left-1/2 top-1/2 h-[70vh] w-[90vw] -translate-x-1/2 -translate-y-1/2" aria-hidden />
      <FloatingCards items={videos} motion={motion} />

      <header className="relative z-10 flex h-16 items-center justify-between px-5 sm:px-8">
        <Logo image={logo} className="text-white" href={inApp ? "/app" : "/"} />
        {!inApp && (
          <Link href="/" className="text-xs text-white/70 hover:text-white">
            ← Volver a la web
          </Link>
        )}
      </header>

      <main className="relative z-10 flex flex-1 items-center justify-center px-4 py-8">{children}</main>

      <footer className="relative z-10 px-4 pb-12 text-center text-xs text-white/70 sm:pb-8">
        {ageNote && (
          <p className="mb-2 text-white/80">
            {ageNote.split(/(mayores de 18 años)/i).map((part, i) => (part.toLowerCase() === "mayores de 18 años" ? <strong key={i} className="text-white">{part}</strong> : <span key={i}>{part}</span>))}
          </p>
        )}
        {/* En la app, la pantalla legal propia (sin el menú de la web ni el aviso de cookies, y con «Volver»). */}
        <nav className="flex flex-wrap justify-center gap-x-4 gap-y-1" aria-label="Legal">
          <Link href={`${legal}`} className="hover:text-white">Aviso legal</Link>
          <Link href={`${legal}#terminos`} className="hover:text-white">Términos y condiciones</Link>
          <Link href={`${legal}#privacidad`} className="hover:text-white">Política de privacidad</Link>
          <Link href={`${legal}#cookies`} className="hover:text-white">Política de cookies</Link>
        </nav>
      </footer>
    </div>
  );
}
