import Link from "next/link";
import { Logo, type LogoImage } from "@/components/Logo";
import { DEFAULT_AUTH } from "@/lib/auth-providers";
import "./auth-theme.css";

/** Alturas de las barras del ecualizador decorativo (17, como en el diseño), en % del alto. */
const EQ = [34, 58, 42, 76, 52, 90, 64, 46, 82, 60, 38, 70, 94, 56, 44, 66, 30];

/**
 * Pantalla de acceso de la WEB (diseño web del creador, pág. 1): pantalla partida. A la izquierda (desde 1024 px), panel
 * oscuro editorial con el logo, la etiqueta «Para creadores e influencers», el titular y el ecualizador; a la derecha, el
 * formulario sobre fondo Papel en una columna de ≈ 405 px. En móvil solo la columna clara con el logo arriba.
 * El titular sale de Admin → Registro y acceso (titular y segunda línea) si se ha cambiado; si no, el del diseño.
 * La app de iOS no pasa por aquí (AuthShell oscuro de siempre).
 */
export function PaperAuthShell({ children, logo, ageNote, headline, highlight }: { children: React.ReactNode; logo?: LogoImage; ageNote?: string; headline?: string; highlight?: string }) {
  const custom = (headline && headline !== DEFAULT_AUTH.headline) || (highlight && highlight !== DEFAULT_AUTH.highlight);
  const lead = custom ? headline : "Ahora tú decides";
  const accent = custom ? highlight : "cuánto ganas por tus TikToks.";
  return (
    <div className="vz-auth-paper flex min-h-dvh">
      <aside className="relative hidden w-[54%] shrink-0 flex-col justify-between overflow-hidden bg-[#0e0c0b] px-14 py-12 text-[#f4efe7] lg:flex">
        <Logo image={logo} className="text-white" href="/" />
        <div className="relative pb-6">
          {/* Ecualizador decorativo detrás del texto (naranja apagado; quieto con «reducir movimiento»). */}
          <div className="vz-eq pointer-events-none absolute -bottom-12 left-0 flex h-[340px] w-[min(100%,560px)] items-end gap-3 opacity-30" aria-hidden="true">
            {EQ.map((h, i) => (
              <span key={i} className="!w-auto flex-1 !rounded-[2px]" style={{ height: `${h}%`, animationDelay: `${(i * 137) % 900}ms`, animationDuration: `${1.1 + (i % 4) * 0.25}s` }} />
            ))}
          </div>
          <div className="relative max-w-[560px]">
            <p style={{ fontFamily: "var(--font-jetbrains-mono), ui-monospace, monospace" }} className="inline-flex rounded-[4px] border border-[#ff5a36]/60 bg-[#ff5a36]/10 px-2.5 py-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#ff7a5c]">Para creadores e influencers</p>
            <p className="mt-6 text-[clamp(40px,4.2vw,56px)] leading-[0.95] tracking-[-0.045em]" style={{ fontFamily: "var(--font-inter-tight), var(--font-sans)" }}>
              <span className="block font-semibold text-[#f4efe7]">{lead}</span>
              <em className="block font-bold text-[#ff5a36]">{accent}</em>
            </p>
            <p className="mt-6 max-w-[460px] text-lg leading-snug text-[#f4efe7]/80">Pon tu precio, publica con canciones nuevas y cobra por cada vídeo verificado.</p>
          </div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-16 items-center justify-between gap-4 px-4 sm:px-8">
          <span className="lg:invisible">
            <Logo image={logo} className="text-[#14213d]" href="/" />
          </span>
          <Link href="/" className="text-xs font-semibold text-[#5b6478] hover:text-[#14213d]">
            ← Volver a la web
          </Link>
        </header>

        <main className="flex flex-1 justify-center px-4 pb-10 pt-4 sm:pt-8 lg:pt-[72px]">{children}</main>

        <footer className="px-4 pb-10 text-center text-xs text-[#5b6478] sm:pb-8">
          {ageNote && (
            <p className="mb-2">
              {ageNote.split(/(mayores de 18 años)/i).map((part, i) => (part.toLowerCase() === "mayores de 18 años" ? <strong key={i} className="text-[#14213d]">{part}</strong> : <span key={i}>{part}</span>))}
            </p>
          )}
          <nav className="flex flex-wrap justify-center gap-x-4 gap-y-1" aria-label="Legal">
            <Link href="/legal" className="hover:text-[#14213d]">Aviso legal</Link>
            <Link href="/legal#terminos" className="hover:text-[#14213d]">Términos y condiciones</Link>
            <Link href="/legal#privacidad" className="hover:text-[#14213d]">Política de privacidad</Link>
            <Link href="/legal#cookies" className="hover:text-[#14213d]">Política de cookies</Link>
          </nav>
        </footer>
      </div>
    </div>
  );
}
