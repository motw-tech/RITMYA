"use client";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import type { CreatorAccount } from "@/lib/database.types";
import { AUDIENCE_COUNTRIES, creatorPricing, formatEur, formatNumber, type PricingParams } from "@/lib/pricing";
import { platformLabel } from "@/lib/platforms";
import { savePrice } from "./actions";
import { StepError, type StepProps } from "./StepShared";
import { MinimumPanel } from "./MinimumPanel";
import { creatorMinimumStatus, type CreatorMinimum } from "@/lib/creator/minimum";

/**
 * Paso 4: audiencia y lo que va a cobrar. Solo informativo (reunión del 09/11/2026): el rango (×0,5 y ×2 del precio
 * de referencia) sale de creatorPricing, la misma función que valida el servidor al guardar (#112). Se guarda el
 * precio de referencia (o el mínimo si no hay cifras medidas).
 */
export function StepPrice({ pending, error, run, go, accounts, setAccounts, params, minimum, scrapingEnabled, audience, setAudience, initialPriceCents }: StepProps & { accounts: CreatorAccount[]; setAccounts: (fn: (xs: CreatorAccount[]) => CreatorAccount[]) => void; params: PricingParams; minimum: CreatorMinimum; scrapingEnabled: boolean; audience: string; setAudience: (v: string) => void; initialPriceCents: number | null }) {
  const router = useRouter();
  const id = useId();
  const pricing = creatorPricing(accounts, audience, params);
  const ref = pricing.confirmed ?? pricing.estimated;
  const { min, max } = pricing.bounds;
  // Se guarda el precio de referencia dentro del rango (el creador no lo elige).
  const clamp = (v: number) => Math.min(max, Math.max(min, v));
  const [price, setPrice] = useState<number>(clamp(ref ? ref.cents / 100 : initialPriceCents ? initialPriceCents / 100 : min));
  // Sin llegar al mínimo para entrar (TikTok) no se envía el perfil; el servidor lo vuelve a comprobar.
  const reachesMinimum = creatorMinimumStatus(accounts, minimum).status === "ok";

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-2xl font-extrabold uppercase tracking-tight">Lo que vas a cobrar</h1>
        <p className="mt-1 text-sm text-white/65">Cobras un precio fijo por cada vídeo aprobado, haga las views que haga.</p>
      </div>

      <div>
        <label className="mb-1.5 block text-sm font-semibold" htmlFor={`${id}-audience`}>¿De dónde es la mayoría de tu audiencia?</label>
        <select
          id={`${id}-audience`}
          className="vz-auth-input"
          value={audience}
          aria-describedby={`${id}-audience-help`}
          onChange={(e) => {
            setAudience(e.target.value);
            const next = creatorPricing(accounts, e.target.value, params);
            const r = next.confirmed ?? next.estimated;
            if (r) setPrice(r.cents / 100);
          }}
        >
          {AUDIENCE_COUNTRIES.map(([v, l]) => (<option key={v} value={v}>{l}</option>))}
        </select>
        <p id={`${id}-audience-help`} className="mt-1 text-xs text-dim">Lo ves en las estadísticas de tu cuenta (en TikTok: Herramientas del creador → Análisis → Espectadores).</p>
      </div>

      {/* Solo informativo (reunión del 09/11/2026): el creador no fija su precio; el rango sale de sus views. */}
      <div className="rounded-xl bg-brand/15 p-5">
        <p className="text-sm text-white/75">Vas a cobrar por vídeo</p>
        <p className="mt-1 font-display text-3xl font-extrabold">entre {formatEur(min * 100)} y {formatEur(max * 100)}</p>
        <p className="mt-2 text-sm text-white/75">según la popularidad del artista de cada campaña. En cada una propones tu precio dentro de ese rango y el artista lo acepta o te hace una contraoferta.</p>
        {ref && <p className="mt-3 text-sm">Tu precio de referencia: <strong>{formatEur(ref.cents)}</strong></p>}
        <p className="mt-3 text-xs text-white/60">
          Lo calculamos con tus views medias de los últimos 6 meses{ref ? ` (${formatNumber(ref.views)} en ${platformLabel(ref.platform)})` : ""} y el país de tu audiencia. Si tu cuenta crece, el rango sube.
        </p>
      </div>
      {!reachesMinimum && (
        <MinimumPanel accounts={accounts} minimum={minimum} run={run} pending={pending} scrapingEnabled={scrapingEnabled} onMeasured={(acc) => setAccounts((xs) => [...xs.filter((x) => x.platform !== acc.platform), acc])} />
      )}
      <StepError error={error} />
      <div className="flex gap-2">
        <button type="button" className="rounded-lg px-4 py-2 text-sm font-semibold text-white/70 hover:text-white" onClick={() => go(3)}>Atrás</button>
        <button type="button" className="vz-auth-primary !w-auto px-6" disabled={pending || !reachesMinimum} onClick={() => run(() => savePrice({ price_eur: clamp(Number.isFinite(price) ? price : min), audience_country: audience }), () => router.push("/app/creador"))}>
          {pending ? "Guardando…" : "Enviar perfil a revisión"}
        </button>
      </div>
    </div>
  );
}
