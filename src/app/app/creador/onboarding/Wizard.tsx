"use client";
import { useState, useTransition } from "react";
import type { CreatorAccount } from "@/lib/database.types";
import { cpmMedianFor, type PricingParams } from "@/lib/pricing";
import type { CreatorMinimum } from "@/lib/creator/minimum";
import { StepBasics } from "./StepBasics";
import { StepAccounts } from "./StepAccounts";
import { StepArtists, StepSounds, type NicheValue } from "./StepNiche";
import { StepPrice, type RitmyaOnboarding } from "./StepPrice";
import { Intro } from "./Intro";
import { HowItWorks, OnboardingDone } from "./AppScreens";
import type { StepProps } from "./StepShared";
import { Logo, type LogoImage } from "@/components/Logo";

export interface CreatorInput {
  display_name: string;
  country: string;
  niches: string[];
  favorite_artists: string[];
  content_language: string;
  audience_country: string;
  price_cents: number | null;
  fiscal_kind: string;
  city: string;
  birth_date: string;
  gender: string;
}

const STEPS = ["Tú", "TikTok", "Sonidos", "Artistas", "Tu precio"];

/**
 * Asistente de alta (#238): cada paso es su propio componente. Desde el 16/11/2026 son 5 pantallas para 4 pasos guardados
 * (onboarding_step): «Sonidos» y «Artistas» se guardan juntos al salir de «Artistas»; el paso 4 guardado es «Lo que cobras».
 */
export function Wizard({ initialStep, termsPending: initialTermsPending = false, creator, accounts: initialAccounts, params, minimum, scrapingEnabled, feePct = 10, contactHref = null, introVideoUrl = null, inApp = false, logo, ritmya }: { initialStep: number; /** Bloque 6a: invitado por Ritmya, precio fijo y alta con código. */ ritmya?: RitmyaOnboarding; termsPending?: boolean; creator: CreatorInput; accounts: CreatorAccount[]; params: PricingParams; minimum: CreatorMinimum; scrapingEnabled: boolean; feePct?: number; contactHref?: string | null; introVideoUrl?: string | null; /** App de iOS: «Así funciona RITMYA» al empezar y «Listo» con las notificaciones al acabar (especificación). */ inApp?: boolean; /** Web: logo de la barra superior. */ logo?: LogoImage }) {
  const [step, setStep] = useState(initialStep >= 4 ? 5 : Math.max(1, initialStep));
  const [how, setHow] = useState(inApp && initialStep <= 1);
  const [done, setDone] = useState(false);
  // «Cómo funciona» (19/11/2026): al terminar el paso de TikTok, ya con sus cifras medidas, y una sola vez.
  const [intro, setIntro] = useState(false);
  const [introSeen, setIntroSeen] = useState(false);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [accounts, setAccounts] = useState<CreatorAccount[]>(initialAccounts);
  // La audiencia ya no se pregunta en el alta (AD6): se usa la que tuviera (por defecto, España) solo para el ejemplo.
  const audience = creator.audience_country || "ES";
  // Lo ya guardado de cada paso vive aquí: al volver con «Atrás» el paso se abre con lo último guardado.
  const [basics, setBasics] = useState({ name: creator.display_name, country: creator.country, fiscalKind: creator.fiscal_kind, city: creator.city, birthDate: creator.birth_date, gender: creator.gender });
  // Términos pendientes (alta con Apple, Google o Discord): se aceptan en el paso 1, una vez.
  const [termsPending, setTermsPending] = useState(initialTermsPending);
  const [niche, setNiche] = useState<NicheValue>({ niches: creator.niches, lang: creator.content_language, artists: creator.favorite_artists });

  const go = (n: number) => {
    setError(null);
    // De TikTok a Sonidos (solo hacia delante): antes, «Cómo funciona» con sus cifras.
    if (n === 3 && step === 2 && !introSeen) setIntro(true);
    setStep(n);
  };
  const run: StepProps["run"] = (fn, then) =>
    start(async () => {
      setError(null);
      const r = await fn();
      if (!r.ok) setError(r.error ?? "No se ha podido guardar.");
      else then?.();
    });
  const shared: StepProps = { pending, error, run, go };

  const tiktok = accounts.find((a) => a.platform === "tiktok") ?? null;
  const introScreen = <Intro videoUrl={introVideoUrl} median={cpmMedianFor(accounts, "tiktok")} handle={tiktok?.handle ?? null} feePct={feePct} onDone={() => { setIntro(false); setIntroSeen(true); }} />;
  const stepScreen = (
    <>
      {step === 1 && <StepBasics {...shared} initial={basics} termsRequired={termsPending} onSaved={(v) => { setBasics(v); setTermsPending(false); }} />}
      {step === 2 && <StepAccounts {...shared} accounts={accounts} setAccounts={setAccounts} scrapingEnabled={scrapingEnabled} minimum={minimum} />}
      {step === 3 && <StepSounds go={go} value={niche} onChange={setNiche} />}
      {step === 4 && <StepArtists {...shared} value={niche} onSaved={setNiche} />}
      {step === 5 && <StepPrice {...shared} accounts={accounts} setAccounts={setAccounts} params={params} minimum={minimum} scrapingEnabled={scrapingEnabled} audience={audience} initialPriceCents={creator.price_cents} ritmya={ritmya} feePct={feePct} contactHref={contactHref} onFinished={inApp ? () => setDone(true) : undefined} />}
    </>
  );

  // Web (diseño web del creador, págs. 2–3): fondo Papel, barra superior con el logo y los pasos, y el paso a lo ancho
  // (hasta ~980 px; los pasos se parten en dos columnas cuando hay sitio: @container).
  if (!inApp) {
    return (
      <>
        <header className="border-b border-[#ece6dc] bg-[#fbf8f3]">
          <div className="mx-auto flex min-h-[62px] w-full max-w-[1100px] items-center justify-between gap-4 px-4 py-3 sm:px-8">
            <span className="shrink-0">
              <Logo image={logo} href="/" className="text-[#14213d]" />
            </span>
            <ol className="flex items-center gap-1.5 sm:gap-2.5" aria-label="Pasos del alta">
              {STEPS.map((t, i) => {
                const n = i + 1;
                const reached = n <= step;
                const current = n === step;
                return (
                  <li key={t} className="flex items-center gap-1.5 sm:gap-2.5" aria-current={current ? "step" : undefined}>
                    <span className="flex items-center gap-2">
                      <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold tabular-nums ${reached ? "bg-[#14213d] text-white" : "border border-[#d8cfc1] bg-white text-[#5b6478]"}`} aria-hidden="true">{n}</span>
                      <span className={`text-sm font-bold ${reached ? "text-[#14213d]" : "text-[#5b6478]"} ${current ? "sr-only sm:not-sr-only" : "sr-only lg:not-sr-only"}`}>
                        <span className="sr-only">Paso {n} de {STEPS.length}: </span>
                        {t}
                      </span>
                    </span>
                    {n < STEPS.length && <span className="h-px w-3 bg-[#d8cfc1] lg:w-5" aria-hidden="true" />}
                  </li>
                );
              })}
            </ol>
          </div>
        </header>
        <main className="@container mx-auto w-full max-w-[1028px] flex-1 px-4 py-8 sm:px-6 lg:py-10">{intro ? introScreen : stepScreen}</main>
      </>
    );
  }

  const card = "vz-auth-card rounded-2xl border border-white/10 bg-[#141416]/95 p-6 text-white shadow-[0_30px_80px_rgba(0,0,0,.6)] backdrop-blur sm:p-8";
  if (how) return <div className={card}><HowItWorks videoUrl={introVideoUrl} onStart={() => setHow(false)} /></div>;
  if (done) return <div className={card}><OnboardingDone /></div>;
  if (intro) return <div className={card}>{introScreen}</div>;

  return (
    <div className={card}>
      <p className="mb-3 text-right font-mono text-xs uppercase tracking-[0.2em] text-brand">Paso {step} de {STEPS.length}</p>
      <ol className="mb-7 flex items-center gap-2 text-xs" aria-label="Pasos del alta">
        {STEPS.map((t, i) => (
          <li key={t} className={`flex items-center gap-2 ${i + 1 === step ? "text-brand" : "text-dim"}`} aria-current={i + 1 === step ? "step" : undefined}>
            <span className={`flex h-6 w-6 items-center justify-center rounded-full border text-[11px] font-semibold ${i + 1 <= step ? "border-brand bg-brand text-on-brand" : "border-white/20"}`}>{i + 1}</span>
            <span className="hidden sm:inline">{t}</span>
            {i < STEPS.length - 1 && <span className="mx-1 h-px w-6 bg-white/15" aria-hidden />}
          </li>
        ))}
      </ol>

      {stepScreen}
    </div>
  );
}
