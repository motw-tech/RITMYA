"use client";
import { useState, type ReactNode } from "react";
import { Icon, type IconName } from "@/components/app/icons";
import { creatorGetsCents, tierRangesFor } from "@/lib/cpm-tiers";
import { FORMAT_INFO, rangeText, type Format } from "@/lib/campaign-formats";
import { formatEur, formatMoney, formatNumber } from "@/lib/pricing";

/**
 * «Cómo funciona» (19/11/2026): cuatro pantallas cortas justo después de conectar el TikTok, con SUS cifras: su media
 * de views, lo que puede pedir en cada formato (tramos del Excel, src/lib/cpm-tiers.ts) y lo que le llega de un precio
 * de ejemplo. Si aún no tenemos su media (cuenta sin medir), los mismos textos sin cifras. Si hay vídeo explicativo
 * (Admin → Panel de creador, `onboarding_video_url`), sale en la primera pantalla.
 */
const ORDER: Format[] = ["dance_trend", "lipsync", "photo_trend"];

export function Intro({ onDone, videoUrl, median, handle, feePct = 10 }: { onDone: () => void; videoUrl?: string | null; median: number | null; handle?: string | null; feePct?: number }) {
  const [i, setI] = useState(0);
  const ranges = tierRangesFor(median);
  // Ejemplo de la última pantalla: el centro de su rango en baile, al euro.
  const exampleCents = ranges ? Math.round((ranges.dance_trend.minCents + ranges.dance_trend.maxCents) / 200) * 100 : null;
  const slides: { icon: IconName; title: string; text: string; extra?: ReactNode }[] = [
    median
      ? {
          icon: "tiktok",
          title: "Ya tenemos tu TikTok",
          text: `${handle ? `@${handle}: tus` : "Tus"} vídeos de los últimos 30 días tienen una media de ${formatNumber(median)} views (solo los que llevan canción y no son publicidad). Con esa cifra sale tu precio: si tu cuenta crece, sube.`,
        }
      : {
          icon: "tiktok",
          title: "Tu TikTok, tu precio",
          text: "Miramos las views de tus vídeos de los últimos 30 días. Con ellas sale tu precio: cuantas más views, más puedes pedir. Aún estamos midiendo tu cuenta: verás tus cifras al final del alta.",
        },
    {
      icon: "campaigns",
      title: "Elige una campaña",
      text: "Artistas y sellos suben canciones que quieren mover. Tú eliges en cuáles participar y qué vídeo harás: baile, lip sync o fotos.",
    },
    ranges
      ? {
          icon: "money",
          title: "Pide tu precio",
          text: `Con tus ${formatNumber(median)} views, esto es lo que puedes pedir por vídeo. El artista acepta tu precio o te hace una contraoferta.`,
          extra: (
            <ul className="mt-4 grid grid-cols-3 gap-2">
              {ORDER.map((f) => (
                <li key={f} className="au-soft rounded-xl bg-white/[0.06] px-2 py-3 text-center">
                  <Icon name={FORMAT_INFO[f].icon} size={18} className="au-accent mx-auto text-brand" />
                  <span className="au-muted mt-1 block text-xs text-white/60">{FORMAT_INFO[f].label}</span>
                  <span className="block text-sm font-bold">{rangeText(ranges[f].minCents, ranges[f].maxCents)}</span>
                </li>
              ))}
            </ul>
          ),
        }
      : {
          icon: "money",
          title: "Pide tu precio",
          text: "Eliges cuánto pides por vídeo dentro de tu rango, que sale de tus views. El artista lo acepta o te hace una contraoferta.",
        },
    {
      icon: "check",
      title: "Publica y cobra",
      text: `Publicas el vídeo y pegas el enlace. Cobras un precio fijo por cada vídeo aprobado, haga las views que haga${exampleCents ? `: si pides ${formatEur(exampleCents)} por un baile, te llegan ${formatMoney(creatorGetsCents(exampleCents, feePct))}` : ""}. Y si tu vídeo rinde mucho, entras en la bolsa de premios.`,
    },
  ];
  const s = slides[i];
  const last = i === slides.length - 1;
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="flex items-center justify-between">
        <p className="au-accent font-mono text-xs uppercase tracking-[0.2em] text-brand">Cómo funciona · {i + 1} de {slides.length}</p>
        <button type="button" className="au-muted text-sm font-semibold text-white/60 hover:text-white" onClick={onDone}>Saltar</button>
      </div>
      {videoUrl && i === 0 && (
        <video className="aspect-video w-full rounded-xl bg-black" src={videoUrl} controls playsInline preload="metadata">
          Tu navegador no puede reproducir el vídeo.
        </video>
      )}
      <div className="au-panel rounded-2xl border border-white/10 bg-white/[0.03] p-6" aria-live="polite">
        <span className="au-icon-tile flex h-14 w-14 items-center justify-center rounded-2xl bg-brand text-[#141416]"><Icon name={s.icon} size={28} /></span>
        <h1 className="au-big mt-5 font-display text-3xl font-extrabold tracking-tight">{s.title}</h1>
        <p className="au-muted mt-2 text-base text-white/75">{s.text}</p>
        {s.extra}
      </div>
      <div className="flex justify-center gap-2" aria-hidden>
        {slides.map((_, k) => (
          <span key={k} data-on={k === i} className={`au-dot h-1.5 rounded-full transition-all ${k === i ? "w-8 bg-brand" : "w-1.5 bg-white/25"}`} />
        ))}
      </div>
      <div className="flex gap-2">
        {i > 0 && <button type="button" className="au-back rounded-lg px-4 py-2 text-sm font-semibold text-white/70 hover:text-white" onClick={() => setI(i - 1)}>Atrás</button>}
        <button type="button" className="vz-auth-primary" onClick={() => (last ? onDone() : setI(i + 1))}>{last ? "Seguir con el alta" : "Siguiente"}</button>
      </div>
    </div>
  );
}
