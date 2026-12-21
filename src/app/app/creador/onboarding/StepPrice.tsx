"use client";
import { useRouter } from "next/navigation";
import { useEffect, useId, useState } from "react";
import type { CreatorAccount } from "@/lib/database.types";
import { cpmMedianFor, creatorPricing, formatEur, formatMoney, formatNumber, type PricingParams } from "@/lib/pricing";
import { creatorGetsCents, tierRangesFor } from "@/lib/cpm-tiers";
import { FORMAT_INFO, type Format } from "@/lib/campaign-formats";
import { Icon } from "@/components/app/icons";
import { clampEur, PriceSlider } from "@/components/app/creator/PriceSlider";
import { savePrice } from "./actions";
import { StepError, type StepProps } from "./StepShared";
import { MinimumPanel } from "./MinimumPanel";
import { canSubmitProfile, creatorMinimumStatus, type CreatorMinimum } from "@/lib/creator/minimum";

/** Orden de las pestañas, como en el diseño del 19/11/2026: baile, lip sync, fotos. */
const TABS: Format[] = ["dance_trend", "lipsync", "photo_trend"];

/**
 * Último paso: «Este es tu precio» (19/11/2026). Con su mediana de views de los últimos 30 días enseña, por formato, el
 * rango que puede pedir en una campaña (tramos del Excel, src/lib/cpm-tiers.ts) y un deslizador de ejemplo: «Pides X € ·
 * Cobras Y €» (lo que le llega; sin nombrar el porcentaje de comisión). El deslizador es solo un ejemplo: no se guarda. Al aceptar se guarda el
 * perfil como antes (saveProfileAndPrice, con el precio de referencia dentro de sus límites) y pasa a revisión.
 */
/** Bloque 6a: alta invitada por Ritmya (no la frena el mínimo), precio fijo y alta con código (dice cuánto cobra). */
export type RitmyaOnboarding = { invited: boolean; fixedCents: number | null; code: "macro" | "music" | null; requestedCents: number | null };

export function StepPrice({
  pending,
  error,
  run,
  go,
  accounts,
  setAccounts,
  params,
  minimum,
  scrapingEnabled,
  audience,
  initialPriceCents,
  feePct,
  contactHref,
  onFinished,
  ritmya,
}: StepProps & {
  ritmya?: RitmyaOnboarding;
  accounts: CreatorAccount[];
  setAccounts: (fn: (xs: CreatorAccount[]) => CreatorAccount[]) => void;
  params: PricingParams;
  minimum: CreatorMinimum;
  scrapingEnabled: boolean;
  /** La de su perfil, si la tenía (ya no se pregunta en el alta: AD6 de la auditoría de Joan). */
  audience: string;
  initialPriceCents: number | null;
  feePct: number;
  contactHref: string | null;
  /** App: en vez de ir al panel, la pantalla «Listo» (Wizard). */
  onFinished?: () => void;
}) {
  const router = useRouter();
  const id = useId();
  const median = cpmMedianFor(accounts, "tiktok");
  const ranges = tierRangesFor(median);
  const [tab, setTab] = useState<Format>("dance_trend");
  const range = ranges?.[tab] ?? null;
  const minEur = range ? range.minCents / 100 : 0;
  const maxEur = range ? range.maxCents / 100 : 0;
  // Ejemplo de partida: tres cuartos del rango (en el diseño, 27 € de 5–36 €).
  const start = (f: Format) => {
    const r = ranges?.[f];
    return r ? Math.round((r.minCents + (r.maxCents - r.minCents) * 0.75) / 100) : 0;
  };
  const [ask, setAsk] = useState<number>(() => start("dance_trend"));
  const askEur = clampEur(ask, minEur, maxEur);
  // Un momento de «calculando» al llegar (reunión del 16/11/2026).
  const [calculating, setCalculating] = useState(true);
  useEffect(() => {
    const t = setTimeout(() => setCalculating(false), 1500);
    return () => clearTimeout(t);
  }, []);
  // Lo que se guarda en el perfil no cambia (precio de referencia dentro de sus límites, #112); el servidor lo valida.
  const pricing = creatorPricing(accounts, audience, params);
  const ref = pricing.confirmed ?? pricing.estimated;
  const { min, max } = pricing.bounds;
  const profilePrice = clampEur(ref ? ref.cents / 100 : initialPriceCents ? initialPriceCents / 100 : min, min, max);
  // Mínimo para entrar (TikTok): sin llegar se puede enviar y lo revisa el equipo (AD5); sin cifras leídas, todavía no.
  // El servidor lo vuelve a comprobar.
  const minimumStatus = creatorMinimumStatus(accounts, minimum).status;
  const reachesMinimum = minimumStatus === "ok";
  const invited = !!ritmya?.invited;
  const fixedCents = ritmya?.fixedCents ?? null;
  const code = ritmya?.code ?? null;
  const [requested, setRequested] = useState<string>(ritmya?.requestedCents ? String(ritmya.requestedCents / 100) : "");
  const requestedEur = Number(requested.replace(",", "."));
  const requestedOk = !code || (Number.isFinite(requestedEur) && requestedEur >= 1 && requestedEur <= 100_000);
  // Invitado por Ritmya: sigue adelante salga lo que salga en sus cifras (bloque 6a).
  const canSubmit = (invited || canSubmitProfile(minimumStatus)) && requestedOk;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="au-big font-display text-4xl font-extrabold leading-none tracking-tight sm:text-5xl">
          Este es tu <span className="au-accent italic text-brand">precio.</span>
        </h1>
        <p className="au-muted mt-3 text-base text-white/70">
          {median ? (
            <>Con tus <strong className="au-fg text-white">{formatNumber(median)} views de mediana</strong> en los últimos 30 días. Mueve la barra para ver cuánto cobrarías según tus views.</>
          ) : (
            <>Lo calculamos con la mediana de views de tus vídeos de los últimos 30 días.</>
          )}
        </p>
      </div>

      {/* Web ancha: el precio a la izquierda; mínimo y botones a la derecha. En la app, en columna. */}
      <div className="grid gap-6 @3xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] @3xl:items-start @3xl:gap-5">
        <div className="space-y-6 @3xl:space-y-4">
          {ranges && fixedCents == null && (
            <div role="tablist" aria-label="Tipo de vídeo" className="grid grid-cols-3 gap-2">
              {TABS.map((f) => {
                const on = f === tab;
                return (
                  <button
                    key={f}
                    type="button"
                    role="tab"
                    aria-selected={on}
                    aria-controls={`${id}-panel`}
                    className={`au-option flex flex-col items-center gap-2 rounded-xl border px-2 py-4 text-sm font-semibold transition ${on ? "border-brand bg-brand text-[#141416]" : "border-white/10 bg-white/[0.03] text-white hover:border-white/25"}`}
                    onClick={() => {
                      setTab(f);
                      setAsk(start(f));
                    }}
                  >
                    <Icon name={FORMAT_INFO[f].icon} size={22} />
                    {FORMAT_INFO[f].label}
                  </button>
                );
              })}
            </div>
          )}

          <div id={`${id}-panel`} role={ranges ? "tabpanel" : undefined} className="au-panel rounded-2xl border border-brand/40 bg-black/30 p-5 sm:p-6" aria-live="polite">
            {fixedCents != null ? (
              <>
                <p className="au-fg font-mono text-xs uppercase tracking-[0.15em] text-white/80">Tu precio por vídeo</p>
                <div className="mt-5 flex items-start justify-between gap-3">
                  <div>
                    <p className="au-muted text-sm text-white/60">Precio</p>
                    <p className="font-display text-6xl font-extrabold leading-none tracking-tight">{formatEur(fixedCents)}</p>
                  </div>
                  <div className="text-right">
                    <p className="au-muted text-sm text-white/60">Cobras</p>
                    <p className="font-display text-3xl font-extrabold text-brand">{formatMoney(creatorGetsCents(fixedCents, feePct))}</p>
                  </div>
                </div>
                <p className="au-muted mt-6 text-sm text-white/70">Lo ha fijado Ritmya contigo: es el mismo en todos los formatos y en todas las campañas.</p>
              </>
            ) : calculating ? (
              <>
                <p className="au-muted text-sm text-white/70">Calculando tu precio…</p>
                <p className="mt-3 h-12 w-40 animate-pulse rounded-lg bg-white/10 au-skeleton" aria-hidden="true" />
              </>
            ) : range ? (
              <>
                <div className="flex items-baseline justify-between gap-3 text-xs sm:text-sm">
                  <p className="au-fg whitespace-nowrap font-mono uppercase tracking-[0.15em] text-white/80">Campaña de {FORMAT_INFO[tab].label.toLowerCase()}</p>
                  <p className="au-muted text-right text-white/55">Ejemplo de solicitud</p>
                </div>
                <div className="mt-5 flex items-start justify-between gap-3">
                  <div>
                    <p className="au-muted text-sm text-white/60">Pides</p>
                    <p className="font-display text-6xl font-extrabold leading-none tracking-tight">{formatEur(askEur * 100)}</p>
                  </div>
                  <div className="text-right">
                    <p className="au-muted text-sm text-white/60">Cobras</p>
                    <p className="font-display text-3xl font-extrabold text-brand">{formatMoney(creatorGetsCents(askEur * 100, feePct))}</p>
                  </div>
                </div>
                <p className="au-muted mt-6 text-sm text-white/70">Ejemplo: mueve la barra para ver cuánto cobrarías</p>
                <div className="mt-3">
                  <PriceSlider id={`${id}-ask`} label={`Lo que pedirías en una campaña de ${FORMAT_INFO[tab].label.toLowerCase()}`} value={askEur} onChange={setAsk} min={minEur} max={maxEur} variant="auth" showNumber={false} showRange={false} />
                </div>
                <p className="au-muted mt-2 flex justify-between text-sm text-white/60" aria-hidden>
                  <span>Mínimo {formatEur(range.minCents)}</span>
                  <span>Máximo {formatEur(range.maxCents)}</span>
                </p>
              </>
            ) : (
              <p className="au-muted text-sm text-white/70">Aún no tenemos medidas las views de tu TikTok. En cuanto las tengamos verás aquí cuánto puedes pedir por vídeo.</p>
            )}
          </div>
        </div>

        <div className="space-y-6 @3xl:space-y-5">
          <p className="au-muted text-base text-white/70">
            Por cada vídeo aprobado cobras un precio fijo: lo que ves en «Cobras». Si tu vídeo rinde por encima de lo esperado, entras en la <strong className="au-fg text-white">bolsa de premios</strong>. {fixedCents == null && "Tu rango cambia si tu perfil sube o baja."}
          </p>

          {code && (
            <div>
              <label className="label au-fg text-white" htmlFor={`${id}-requested`}>¿Cuánto cobras por vídeo? (€)</label>
              <input id={`${id}-requested`} className="vz-auth-input" type="number" inputMode="decimal" min={1} max={100000} step="1" value={requested} onChange={(e) => setRequested(e.target.value)} placeholder="Por ejemplo, 500" aria-describedby={`${id}-requested-help`} />
              <p id={`${id}-requested-help`} className="au-muted mt-1 text-sm text-white/60">
                {code === "macro" ? "Has entrado como macroinfluencer" : "Has entrado como creador de contenido de música"}: dinos tu precio y lo revisamos contigo antes de que te vean los artistas.
              </p>
            </div>
          )}
          {!reachesMinimum && !invited && (
            <MinimumPanel accounts={accounts} minimum={minimum} run={run} pending={pending} scrapingEnabled={scrapingEnabled} onMeasured={(acc) => setAccounts((xs) => [...xs.filter((x) => x.platform !== acc.platform), acc])} />
          )}
          <StepError error={error} />

          <button
            type="button"
            className="vz-auth-primary au-lg flex items-center justify-center gap-2 !py-4 text-lg"
            disabled={pending || !canSubmit}
            onClick={() => run(() => savePrice({ price_eur: fixedCents != null ? fixedCents / 100 : profilePrice, requested_eur: code ? requestedEur : null }), () => (onFinished ? onFinished() : router.replace("/app/creador/campanas")))}
          >
            {pending ? "Guardando…" : (<>Aceptar y entrar <Icon name="chevron" size={18} /></>)}
          </button>
          <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
            <button type="button" className="au-back font-semibold text-white/60 hover:text-white" onClick={() => go(4)}>Atrás</button>
            {contactHref && (
              <a href={contactHref} target="_blank" rel="noreferrer noopener" className="au-link text-brand underline underline-offset-4 hover:text-white">¿Crees que deberías cobrar más? Habla con nosotros</a>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
