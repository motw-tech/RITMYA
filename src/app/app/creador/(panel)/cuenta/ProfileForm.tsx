"use client";
import { useId, useState, useTransition } from "react";
import { PriceSlider, clampEur } from "@/components/app/creator/PriceSlider";
import { FormMessage } from "@/components/app/creator/FormMessage";
import { LANGS, MAX_NICHES, NICHES, knownNiches } from "@/lib/niches";
import { AUDIENCE_COUNTRIES, creatorPricing, formatEur, type PricedAccount, type PricingParams } from "@/lib/pricing";
import { platformLabel } from "@/lib/platforms";
import type { Msg } from "@/lib/creator/result";
import { saveProfile } from "./actions";

/**
 * Perfil de creador y precio por vídeo (#112, #115, #123). El sugerido y los límites salen de creatorPricing, la misma
 * función que usa el servidor al guardar; se guarda todo junto o nada.
 */
export function ProfileForm({ initial, params, accounts, priceCents, overrideCents = null, reviewStatus }: { initial: { niches: string[]; content_language: string; audience_country: string }; params: PricingParams; accounts: PricedAccount[]; priceCents: number | null; overrideCents?: number | null; reviewStatus: string }) {
  const id = useId();
  const [niches, setNiches] = useState<string[]>(knownNiches(initial.niches));
  const [lang, setLang] = useState(initial.content_language);
  const [audience, setAudience] = useState(initial.audience_country);
  const pricing = creatorPricing(accounts, audience, params, overrideCents);
  const ref = pricing.manual ? { cents: pricing.manual } : pricing.confirmed ?? pricing.estimated;
  const [price, setPrice] = useState<number>(priceCents ? priceCents / 100 : ref ? ref.cents / 100 : pricing.bounds.min);
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const { min, max } = pricing.bounds;
  // Suspendido o rechazado definitivamente (D1-1): no puede guardar ni reenviar.
  const suspended = reviewStatus === "suspended" || reviewStatus === "rejected_final";

  return (
    <form
      className="space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await saveProfile({ niches, content_language: lang, audience_country: audience, price_eur: clampEur(price, min, max) });
          setMsg(r.ok ? { ok: true, text: r.data?.submitted ? "Guardado y enviado a revisión de nuevo." : "Guardado." } : { ok: false, text: r.error ?? "No se ha podido guardar." });
        });
      }}
    >
      <fieldset>
        <legend className="label flex w-full items-center justify-between"><span>Tipo de vídeos que haces</span><span className={`text-xs font-normal ${niches.length >= MAX_NICHES ? "text-brand" : "text-subtle"}`}>{niches.length}/{MAX_NICHES}</span></legend>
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
      <div className="rounded-xl border border-white/10 p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <label className="text-sm font-semibold" htmlFor={`${id}-price`}>Tu precio por vídeo</label>
          <p className="text-xs text-subtle">
            {pricing.manual
              ? `Sugerido ${formatEur(pricing.manual)} (fijado por Ritmya) · entre ${min} € y ${max} €`
              : pricing.confirmed
              ? `Sugerido ${formatEur(pricing.confirmed.cents)} (${platformLabel(pricing.confirmed.platform)} vinculada) · entre ${min} € y ${max} €`
              : pricing.estimated
                ? `Orientativo ${formatEur(pricing.estimated.cents)} hasta que vincules tu cuenta de ${platformLabel(pricing.estimated.platform)} · entre ${min} € y ${max} €`
                : `Sin views medidas: entre ${min} € y ${max} €`}
          </p>
        </div>
        <div className="mt-3"><PriceSlider id={`${id}-price`} label="Tu precio por vídeo" value={price} onChange={setPrice} min={min} max={max} step={max - min > 200 ? 5 : 1} /></div>
        <p className="mt-2 text-xs text-dim">Es el precio con el que empieza cada propuesta que envías a una campaña (puedes ajustarlo en cada una dentro de tu rango). Más bajo = más campañas; más alto = menos, pero mejor pagadas.</p>
      </div>
      <div className="flex items-center gap-3">
        <button className="btn-primary" disabled={pending || niches.length === 0 || suspended}>{pending ? "Guardando…" : reviewStatus === "rejected" ? "Guardar y reenviar a revisión" : "Guardar perfil"}</button>
        <FormMessage msg={msg} />
      </div>
    </form>
  );
}
