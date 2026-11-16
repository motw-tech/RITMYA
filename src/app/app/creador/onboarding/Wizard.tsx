"use client";
import { useState, useTransition } from "react";
import type { CreatorAccount } from "@/lib/database.types";
import type { PricingParams } from "@/lib/pricing";
import type { CreatorMinimum } from "@/lib/creator/minimum";
import { StepBasics } from "./StepBasics";
import { StepAccounts } from "./StepAccounts";
import { StepArtists, StepSounds, type NicheValue } from "./StepNiche";
import { StepPrice } from "./StepPrice";
import type { StepProps } from "./StepShared";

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

const STEPS = ["Tú", "TikTok", "Sonidos", "Artistas", "Lo que cobras"];

/**
 * Asistente de alta (#238): cada paso es su propio componente. Desde el 16/11/2026 son 5 pantallas para 4 pasos guardados
 * (onboarding_step): «Sonidos» y «Artistas» se guardan juntos al salir de «Artistas»; el paso 4 guardado es «Lo que cobras».
 */
export function Wizard({ initialStep, termsPending: initialTermsPending = false, creator, accounts: initialAccounts, params, minimum, scrapingEnabled }: { initialStep: number; termsPending?: boolean; creator: CreatorInput; accounts: CreatorAccount[]; params: PricingParams; minimum: CreatorMinimum; scrapingEnabled: boolean }) {
  const [step, setStep] = useState(initialStep >= 4 ? 5 : Math.max(1, initialStep));
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [accounts, setAccounts] = useState<CreatorAccount[]>(initialAccounts);
  const [audience, setAudience] = useState(creator.audience_country || "ES");
  // Lo ya guardado de cada paso vive aquí: al volver con «Atrás» el paso se abre con lo último guardado.
  const [basics, setBasics] = useState({ name: creator.display_name, country: creator.country, fiscalKind: creator.fiscal_kind, city: creator.city, birthDate: creator.birth_date, gender: creator.gender });
  // Términos pendientes (alta con Apple, Google o Discord): se aceptan en el paso 1, una vez.
  const [termsPending, setTermsPending] = useState(initialTermsPending);
  const [niche, setNiche] = useState<NicheValue>({ niches: creator.niches, lang: creator.content_language, artists: creator.favorite_artists });

  const go = (n: number) => {
    setError(null);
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

  return (
    <div className="vz-auth-card rounded-2xl border border-white/10 bg-[#141416]/95 p-6 text-white shadow-[0_30px_80px_rgba(0,0,0,.6)] backdrop-blur sm:p-8">
      <ol className="mb-7 flex items-center gap-2 text-xs" aria-label="Pasos del alta">
        {STEPS.map((t, i) => (
          <li key={t} className={`flex items-center gap-2 ${i + 1 === step ? "text-brand" : "text-dim"}`} aria-current={i + 1 === step ? "step" : undefined}>
            <span className={`flex h-6 w-6 items-center justify-center rounded-full border text-[11px] font-semibold ${i + 1 <= step ? "border-brand bg-brand text-white" : "border-white/20"}`}>{i + 1}</span>
            <span className="hidden sm:inline">{t}</span>
            {i < STEPS.length - 1 && <span className="mx-1 h-px w-6 bg-white/15" aria-hidden />}
          </li>
        ))}
      </ol>

      {step === 1 && <StepBasics {...shared} initial={basics} termsRequired={termsPending} onSaved={(v) => { setBasics(v); setTermsPending(false); }} />}
      {step === 2 && <StepAccounts {...shared} accounts={accounts} setAccounts={setAccounts} scrapingEnabled={scrapingEnabled} minimum={minimum} />}
      {step === 3 && <StepSounds go={go} value={niche} onChange={setNiche} />}
      {step === 4 && <StepArtists {...shared} value={niche} onSaved={setNiche} />}
      {step === 5 && <StepPrice {...shared} accounts={accounts} setAccounts={setAccounts} params={params} minimum={minimum} scrapingEnabled={scrapingEnabled} audience={audience} setAudience={setAudience} initialPriceCents={creator.price_cents} />}
    </div>
  );
}
