import Link from "next/link";
import { Logo, type LogoImage } from "@/components/Logo";
import type { HeroVideoItem } from "@/lib/config";

/** Posiciones de las tarjetas flotantes (porcentajes del viewport), con escala, rotación y desenfoque = profundidad. */
const SLOTS = [
  { x: 6, y: 34, s: 0.9, rot: -8, blur: 3, dur: 11 },
  { x: 14, y: 70, s: 0.8, rot: 6, blur: 5, dur: 13 },
  { x: 22, y: 2, s: 0.95, rot: -4, blur: 0, dur: 10 },
  { x: 36, y: 62, s: 0.6, rot: 5, blur: 6, dur: 12 },
  { x: 60, y: 68, s: 0.75, rot: -6, blur: 2, dur: 14 },
  { x: 72, y: 40, s: 0.65, rot: 9, blur: 7, dur: 9 },
  { x: 80, y: 8, s: 1.0, rot: 4, blur: 0, dur: 12 },
  { x: 88, y: 50, s: 0.85, rot: -5, blur: 4, dur: 11 },
  { x: 48, y: 4, s: 0.55, rot: 3, blur: 8, dur: 13 },
  { x: 92, y: 80, s: 0.7, rot: -10, blur: 3, dur: 10 },
];

const GRADIENTS = [
  "linear-gradient(160deg,#ff5a36,#3b1d16)",
  "linear-gradient(160deg,#1f2a4d,#0b0f1f)",
  "linear-gradient(160deg,#6d28d9,#1a1033)",
  "linear-gradient(160deg,#0ea5e9,#0b2a3a)",
  "linear-gradient(160deg,#c7f464,#1f3a10)",
];

function FloatingCards({ items }: { items: HeroVideoItem[] }) {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      {SLOTS.map((p, i) => {
        const it = items.length ? items[i % items.length] : undefined;
        return (
          <div
            key={i}
            className="vz-float absolute"
            style={{ left: `${p.x}%`, top: `${p.y}%`, "--rot": `${p.rot}deg`, "--dur": `${p.dur}s`, filter: p.blur ? `blur(${p.blur}px)` : undefined, opacity: p.blur > 4 ? 0.55 : 0.9 } as React.CSSProperties}
          >
            <div className="relative overflow-hidden rounded-xl bg-[#1a1a1f] shadow-2xl" style={{ width: 120 * p.s, height: 213 * p.s }}>
              {it?.src ? (
                <video src={it.src} poster={it.poster} className="h-full w-full object-cover" muted autoPlay loop playsInline preload="metadata" />
              ) : it?.poster ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={it.poster} alt="" className="h-full w-full object-cover" />
              ) : (
                <div className="h-full w-full" style={{ background: GRADIENTS[i % GRADIENTS.length] }} />
              )}
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent p-2 text-[9px] text-white/90" style={{ fontSize: 9 * Math.max(0.8, p.s) }}>
                <p className="font-semibold">{it?.handle ?? "@creador"}</p>
                <p className="text-white/70">{it?.likes ? `${it.likes} me gusta` : "Vídeo con tu sound"}</p>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function AuthShell({ children, videos, logo, ageNote }: { children: React.ReactNode; videos: HeroVideoItem[]; logo?: LogoImage; ageNote?: string }) {
  return (
    <div className="vz-auth relative flex min-h-screen flex-col overflow-hidden">
      <div className="vz-auth-dots absolute inset-0" aria-hidden />
      <div className="vz-auth-glow absolute left-1/2 top-1/2 h-[70vh] w-[90vw] -translate-x-1/2 -translate-y-1/2" aria-hidden />
      <FloatingCards items={videos} />

      <header className="relative z-10 flex h-16 items-center justify-between px-5 sm:px-8">
        <Logo image={logo} className="text-white" />
        <Link href="/" className="text-xs text-white/60 hover:text-white">
          ← Volver a la web
        </Link>
      </header>

      <main className="relative z-10 flex flex-1 items-center justify-center px-4 py-8">{children}</main>

      <footer className="relative z-10 px-4 pb-8 text-center text-xs text-white/60">
        {ageNote && (
          <p className="mb-2 text-white/80">
            {ageNote.split(/(mayores de 18 años)/i).map((part, i) => (part.toLowerCase() === "mayores de 18 años" ? <strong key={i} className="text-white">{part}</strong> : <span key={i}>{part}</span>))}
          </p>
        )}
        <nav className="flex flex-wrap justify-center gap-x-4 gap-y-1">
          <Link href="/legal" className="hover:text-white">Aviso legal</Link>
          <Link href="/legal#terminos" className="hover:text-white">Términos y condiciones</Link>
          <Link href="/legal#privacidad" className="hover:text-white">Política de privacidad</Link>
          <Link href="/legal#cookies" className="hover:text-white">Política de cookies</Link>
        </nav>
      </footer>
    </div>
  );
}
