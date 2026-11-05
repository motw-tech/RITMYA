"use client";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { PriceSlider } from "@/components/app/creator/PriceSlider";
import type { CreatorAccount } from "@/lib/database.types";
import { AUDIENCE_COUNTRIES, creatorPricing, formatEur, formatNumber, type PricingParams } from "@/lib/pricing";
import { platformLabel } from "@/lib/platforms";
import { savePrice } from "./actions";
import { StepError, type StepProps } from "./StepShared";
import { MinimumPanel } from "./MinimumPanel";
import { creatorMinimumStatus, type CreatorMinimum } from "@/lib/creator/minimum";

/**
 * Paso 4: audiencia y precio. El sugerido y los límites salen de creatorPricing, la misma función que valida el
 * servidor al guardar (#112). Con cuentas medidas pero aún sin vincular, el precio es orientativo (#32); con cifras
 * escritas a mano no hay sugerido (#100).
 */
export function StepPrice({ pending, error, run, go, accounts, setAccounts, params, minimum, scrapingEnabled, audience, setAudience, initialPriceCents }: StepProps & { accounts: CreatorAccount[]; setAccounts: (fn: (xs: CreatorAccount[]) => CreatorAccount[]) => void; params: PricingParams; minimum: CreatorMinimum; scrapingEnabled: boolean; audience: string; setAudience: (v: string) => void; initialPriceCents: number | null }) {
  const router = useRouter();
  const id = useId();
  const pricing = creatorPricing(accounts, audience, params);
  const ref = pricing.confirmed ?? pricing.estimated;
  const { min, max } = pricing.bounds;
  const [price, setPrice] = useState<number>(initialPriceCents ? initialPriceCents / 100 : ref ? ref.cents / 100 : min);
  // Sin llegar al mínimo para entrar (TikTok) no se envía el perfil; el servidor lo vuelve a comprobar.
  const reachesMinimum = creatorMinimumStatus(accounts, minimum).status === "ok";

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-2xl font-extrabold uppercase tracking-tight">Tu precio por vídeo</h1>
        <p className="mt-1 text-sm text-white/65">Precio fijo: lo cobras por cada vídeo aprobado, haga las views que haga. Es el punto de partida de tus propuestas en cada campaña.</p>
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
        <p id={`${id}-audience-help`} className="mt-1 text-xs text-dim">Lo ves en las estadísticas de tu cuenta (en TikTok: Herramientas del creador → Análisis → Espectadores). No vale lo mismo una view en España que en otro país.</p>
      </div>

      {ref ? (
        <div className="rounded-lg bg-brand/15 p-4 text-sm">
          <p className="text-base">
            {pricing.confirmed ? "Precio sugerido" : "Precio orientativo"}: <strong>{formatEur(ref.cents)}</strong>
            {!pricing.confirmed && <span className="text-white/70"> (se confirma cuando vincules tu cuenta de {platformLabel(ref.platform)})</span>}
          </p>
          <dl className="mt-3 grid gap-1 text-xs text-white/75 sm:grid-cols-3">
            <div><dt className="text-dim">Views medias por vídeo ({platformLabel(ref.platform)})</dt><dd className="text-white">{formatNumber(ref.views)}</dd></div>
            <div><dt className="text-dim">Orientación</dt><dd className="text-white">{Number(params.cpm_eur).toLocaleString("es-ES")} € por cada 1.000 views</dd></div>
            <div><dt className="text-dim">Audiencia {AUDIENCE_COUNTRIES.find(([v]) => v === audience)?.[1] ?? audience}</dt><dd className="text-white">× {pricing.factor.toLocaleString("es-ES")}</dd></div>
          </dl>
          <p className="mt-3 text-xs text-white/70">Puedes fijar entre {formatEur(min * 100)} y {formatEur(max * 100)}. Un precio más bajo te consigue más campañas; más alto, menos pero mejor pagadas.</p>
        </div>
      ) : (
        <div className="rounded-lg border border-white/10 p-4 text-sm text-white/70">No tenemos views medidas para sugerirte un precio. Pon el tuyo entre {formatEur(min * 100)} y {formatEur(max * 100)}; cuando vincules y midamos tu cuenta, te sugeriremos uno.</div>
      )}

      <div>
        <label className="mb-1.5 block text-sm font-semibold" htmlFor={`${id}-price`}>Tu precio (€ por vídeo)</label>
        <PriceSlider id={`${id}-price`} label="Tu precio por vídeo" value={price} onChange={setPrice} min={min} max={max} step={max - min > 200 ? 5 : 1} variant="auth" />
        <p className="mt-1 text-xs text-dim">Lo puedes cambiar cuando quieras desde Mi cuenta.</p>
      </div>
      {!reachesMinimum && (
        <MinimumPanel accounts={accounts} minimum={minimum} run={run} pending={pending} scrapingEnabled={scrapingEnabled} onMeasured={(acc) => setAccounts((xs) => [...xs.filter((x) => x.platform !== acc.platform), acc])} />
      )}
      <StepError error={error} />
      <div className="flex gap-2">
        <button type="button" className="rounded-lg px-4 py-2 text-sm font-semibold text-white/70 hover:text-white" onClick={() => go(3)}>Atrás</button>
        <button type="button" className="vz-auth-primary !w-auto px-6" disabled={pending || !reachesMinimum} onClick={() => run(() => savePrice({ price_eur: Number.isFinite(price) ? price : 0, audience_country: audience }), () => router.push("/app/creador"))}>
          {pending ? "Guardando…" : "Enviar perfil a revisión"}
        </button>
      </div>
    </div>
  );
}
