"use client";
import { SocialButtons } from "./SocialButtons";
import type { AuthContent } from "@/lib/auth-providers";

/**
 * Inicio de la app (especificación de RITMYA, Inicio): fondo negro, barras de ecualizador naranjas que suben y bajan
 * (quietas con «reducir movimiento»), el titular, Apple / Google y «Crear cuenta con email», y el enlace para artistas.
 */
export function AppWelcome({ auth, next, onEmail, onArtist, onLogin }: { auth: AuthContent; next: string; onEmail: () => void; onArtist: () => void; onLogin: () => void }) {
  return (
    <div className="vz-auth-card w-full max-w-md">
      <div className="vz-eq mb-8 flex h-14 items-end gap-1.5" aria-hidden="true">
        {Array.from({ length: 9 }, (_, i) => (
          <span key={i} style={{ animationDelay: `${(i * 137) % 900}ms` }} />
        ))}
      </div>
      <p className="font-mono text-xs font-semibold uppercase tracking-[0.18em] text-brand">Para creadores e influencers</p>
      <h1 className="mt-3 text-[40px] font-extrabold leading-[1.02] tracking-tight">
        Ahora tú decides <em className="text-brand">cuánto ganas por tus TikToks.</em>
      </h1>
      <p className="mt-4 text-[17px] text-white/75">Pon tu precio, publica con canciones nuevas y cobra por cada vídeo verificado.</p>
      <div className="mt-8 space-y-3">
        <SocialButtons auth={auth} next={next} legalNote />
        <button type="button" onClick={onEmail} className="flex min-h-[52px] w-full items-center justify-center rounded-[14px] border border-white/25 px-4 text-[16px] font-bold text-white transition hover:bg-white/5">
          Crear cuenta con email
        </button>
        <button type="button" onClick={onLogin} className="flex min-h-11 w-full items-center justify-center text-[15px] font-semibold text-white/80">
          Ya tengo cuenta · Entrar
        </button>
      </div>
      <button type="button" onClick={onArtist} className="mt-6 flex min-h-11 w-full items-center justify-center text-[15px] text-white/70">
        ¿Eres artista o sello? <span className="ml-1 font-semibold text-brand">Entra aquí</span>
      </button>
    </div>
  );
}
