"use client";
import { useId, useState, useTransition } from "react";
import { clampEur } from "@/components/app/creator/PriceSlider";
import { FormMessage } from "@/components/app/creator/FormMessage";
import { FAVORITE_ARTISTS, LANGS, MAX_FAVORITE_ARTISTS, MAX_NICHES, NICHES, knownArtists, knownNiches } from "@/lib/niches";
import { AUDIENCE_COUNTRIES, cpmMedianFor, creatorPricing, type PricedAccount, type PricingParams } from "@/lib/pricing";
import { tierRangesFor } from "@/lib/cpm-tiers";
import { FORMAT_INFO, FORMATS, rangeText } from "@/lib/campaign-formats";
import type { Msg } from "@/lib/creator/result";
import { saveProfile } from "./actions";

/**
 * Perfil de creador y precio por vídeo (#112, #115, #123). El sugerido y los límites salen de creatorPricing, la misma
 * función que usa el servidor al guardar; se guarda todo junto o nada.
 */
export function ProfileForm({ initial, params, accounts, priceCents, overrideCents = null, reviewStatus }: { initial: { niches: string[]; favorite_artists?: string[]; content_language: string; audience_country: string }; params: PricingParams; accounts: PricedAccount[]; priceCents: number | null; overrideCents?: number | null; reviewStatus: string }) {
  const id = useId();
  const [niches, setNiches] = useState<string[]>(knownNiches(initial.niches));
  const [artists, setArtists] = useState<string[]>(knownArtists(initial.favorite_artists));
  const [lang, setLang] = useState(initial.content_language);
  const [audience, setAudience] = useState(initial.audience_country);
  const pricing = creatorPricing(accounts, audience, params, overrideCents);
  const ref = pricing.manual ? { cents: pricing.manual } : pricing.confirmed ?? pricing.estimated;
  const price = ref ? ref.cents / 100 : priceCents ? priceCents / 100 : pricing.bounds.min;
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const { min, max } = pricing.bounds;
  const ranges = tierRangesFor(cpmMedianFor(accounts, "tiktok"));
  // Suspendido o rechazado definitivamente (D1-1): no puede guardar ni reenviar.
  const suspended = reviewStatus === "suspended" || reviewStatus === "rejected_final";

  return (
    <form
      className="space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await saveProfile({ niches, favorite_artists: artists, content_language: lang, audience_country: audience, price_eur: clampEur(price, min, max) });
          setMsg(r.ok ? { ok: true, text: r.data?.submitted ? "Guardado y enviado a revisión de nuevo." : "Guardado." } : { ok: false, text: r.error ?? "No se ha podido guardar." });
        });
      }}
    >
      <fieldset>
        <legend className="label flex w-full items-center justify-between"><span>Tipo de sonidos que usas</span><span className={`text-xs font-normal ${niches.length >= MAX_NICHES ? "text-brand" : "text-subtle"}`}>{niches.length}/{MAX_NICHES}</span></legend>
        <div className="flex flex-wrap gap-2">
          {NICHES.map(([v, l]) => {
            const on = niches.includes(v);
            return (
              <button key={v} type="button" className="vz-chip" data-on={on} aria-pressed={on} disabled={!on && niches.length >= MAX_NICHES} onClick={() => setNiches((xs) => (on ? xs.filter((x) => x !== v) : xs.length < MAX_NICHES ? [...xs, v] : xs))}>
                {l}
              </button>
            );
          })}
        </div>
      </fieldset>
      <fieldset>
        <legend className="label flex w-full items-center justify-between"><span>Artistas que sueles usar</span><span className={`text-xs font-normal ${artists.length >= MAX_FAVORITE_ARTISTS ? "text-brand" : "text-subtle"}`}>{artists.length}/{MAX_FAVORITE_ARTISTS}</span></legend>
        <div className="flex flex-wrap gap-2">
          {FAVORITE_ARTISTS.map(([v, l]) => {
            const on = artists.includes(v);
            return (
              <button key={v} type="button" className="vz-chip" data-on={on} aria-pressed={on} disabled={!on && artists.length >= MAX_FAVORITE_ARTISTS} onClick={() => setArtists((xs) => (on ? xs.filter((x) => x !== v) : xs.length < MAX_FAVORITE_ARTISTS ? [...xs, v] : xs))}>
                {l}
              </button>
            );
          })}
        </div>
      </fieldset>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor={`${id}-lang`}>Idioma de tu contenido</label>
          <select id={`${id}-lang`} className="input" value={lang} onChange={(e) => setLang(e.target.value)}>
            {LANGS.map(([v, l]) => (<option key={v} value={v}>{l}</option>))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor={`${id}-aud`}>De dónde es la mayoría de tu audiencia</label>
          <select id={`${id}-aud`} className="input" value={audience} onChange={(e) => setAudience(e.target.value)}>
            {AUDIENCE_COUNTRIES.map(([v, l]) => (<option key={v} value={v}>{l}</option>))}
          </select>
        </div>
      </div>
      {/* Rango por formato según su tramo de views (19/11/2026, src/lib/cpm-tiers.ts). */}
      <div className="rounded-xl border border-border p-4">
        <p className="text-sm font-semibold">Lo que puedes pedir por vídeo</p>
        {ranges ? (
          <ul className="mt-2 grid gap-2 sm:grid-cols-3">
            {FORMATS.slice().reverse().map((f) => (
              <li key={f} className="rounded-lg bg-foreground/[0.04] px-3 py-2">
                <span className="block text-xs text-subtle">{FORMAT_INFO[f].label}</span>
                <span className="block text-lg font-semibold">{rangeText(ranges[f].minCents, ranges[f].maxCents)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-1 text-sm text-subtle">Lo calculamos en cuanto tengamos medidas las views de tu TikTok.</p>
        )}
        <p className="mt-2 text-xs text-subtle">Según la mediana de views de tus vídeos de los últimos 30 días (con canción y sin publicidad). Cobras un 10 % menos de lo que pides. Si tu cuenta crece, tu rango sube.</p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button className="btn-primary" disabled={pending || niches.length === 0 || artists.length === 0 || suspended}>{pending ? "Guardando…" : reviewStatus === "rejected" ? "Guardar y reenviar a revisión" : "Guardar perfil"}</button>
        <FormMessage msg={msg} />
      </div>
    </form>
  );
}
