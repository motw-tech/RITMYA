"use client";
import { useState } from "react";
import { SocialButtons } from "./SocialButtons";
import type { AuthContent } from "@/lib/auth-providers";

const COPY = {
  creator: {
    tag: "Para creadores e influencers",
    lead: "Ahora tú decides ",
    accent: "cuánto ganas por tus TikToks.",
    sub: "Pon tu precio, publica con canciones nuevas y cobra por cada vídeo verificado.",
    switchText: "¿Eres artista o sello?",
  },
  artist: {
    tag: "Para artistas y sellos",
    lead: "Tu música merece moverse ",
    accent: "sin pagar de más.",
    sub: "Ahora tú decides a qué influencer pagas y cuánto le pagas a cada uno.",
    switchText: "¿Eres creador o influencer?",
  },
} as const;

/**
 * Inicio de la app (especificación de RITMYA, Inicio y A_Inicio): fondo negro, barras de ecualizador naranjas que suben
 * y bajan (quietas con «reducir movimiento»), el titular, Apple / Google (solo creadores: el alta social es de creador)
 * y «Crear cuenta con email». El enlace de abajo cambia entre el Inicio del creador y el del artista.
 */
export function AppWelcome({ auth, next, onEmail, onLogin }: { auth: AuthContent; next: string; onEmail: (kind: "creator" | "artist") => void; onLogin: () => void }) {
  const [who, setWho] = useState<"creator" | "artist">("creator");
  const t = COPY[who];
  return (
    <div className="vz-auth-card w-full max-w-md">
      <div className="vz-eq mb-8 flex h-14 items-end gap-1.5" aria-hidden="true">
        {Array.from({ length: 9 }, (_, i) => (
          <span key={i} style={{ animationDelay: `${(i * 137) % 900}ms` }} />
        ))}
      </div>
      <p className="font-mono text-xs font-semibold uppercase tracking-[0.18em] text-brand">{t.tag}</p>
      <h1 className="mt-3 text-[40px] font-extrabold leading-[1.02] tracking-tight">
        {t.lead}<em className="text-brand">{t.accent}</em>
      </h1>
      <p className="mt-4 text-[17px] text-white/75">{t.sub}</p>
      <div className="mt-8 space-y-3">
        {who === "creator" && <SocialButtons auth={auth} next={next} legalNote />}
        <button type="button" onClick={() => onEmail(who)} className="flex min-h-[52px] w-full items-center justify-center rounded-[14px] border border-white/25 px-4 text-[16px] font-bold text-white transition hover:bg-white/5">
          Crear cuenta con email
        </button>
        <button type="button" onClick={onLogin} className="flex min-h-11 w-full items-center justify-center text-[15px] font-semibold text-white/80">
          Ya tengo cuenta · Entrar
        </button>
      </div>
      <button type="button" onClick={() => setWho(who === "creator" ? "artist" : "creator")} className="mt-6 flex min-h-11 w-full items-center justify-center text-[15px] text-white/70">
        {t.switchText} <span className="ml-1 font-semibold text-brand">Entra aquí</span>
      </button>
    </div>
  );
}
