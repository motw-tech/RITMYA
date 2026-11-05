"use client";
import { useId, useState } from "react";
import { LANGS, MAX_NICHES, NICHES, knownNiches } from "@/lib/niches";
import { saveNiche } from "./actions";
import { StepError, type StepProps } from "./StepShared";

/** Paso 3: tipo de contenido e idioma (listas cerradas, #115). */
export function StepNiche({ pending, error, run, go, initial, onSaved }: StepProps & { initial: { niches: string[]; lang: string }; onSaved: (v: { niches: string[]; lang: string }) => void }) {
  const id = useId();
  // Solo contamos nichos de la lista actual (los antiguos no se ven y bloqueaban el límite de 3).
  const [niches, setNiches] = useState<string[]>(knownNiches(initial.niches));
  const [lang, setLang] = useState(LANGS.some(([v]) => v === initial.lang) ? initial.lang : "es");
  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-2xl font-extrabold uppercase tracking-tight">Tu contenido</h1>
        <p className="mt-1 text-sm text-white/65">Para que los artistas sepan qué tipo de vídeos haces. Dos clics y listo.</p>
      </div>
      <fieldset>
        <legend className="mb-1.5 flex w-full items-center justify-between text-sm font-semibold">
          <span>¿Qué tipo de vídeos haces?</span>
          <span className={`text-xs font-normal ${niches.length >= MAX_NICHES ? "text-brand" : "text-dim"}`}>{niches.length}/{MAX_NICHES} elegidos</span>
        </legend>
        <div className="flex flex-wrap gap-2">
          {NICHES.map(([v, l]) => {
            const on = niches.includes(v);
            return (
              <button key={v} type="button" aria-pressed={on} disabled={!on && niches.length >= MAX_NICHES} onClick={() => setNiches((xs) => (on ? xs.filter((x) => x !== v) : xs.length < MAX_NICHES ? [...xs, v] : xs))} className={`rounded-full border px-3 py-1.5 text-sm transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${on ? "border-brand bg-brand text-white" : "border-white/20 text-white/80 hover:border-brand disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-white/20"}`}>
                {l}
              </button>
            );
          })}
        </div>
      </fieldset>
      <div>
        <label className="mb-1.5 block text-sm font-semibold" htmlFor={`${id}-lang`}>Idioma de tu contenido</label>
        <select id={`${id}-lang`} className="vz-auth-input" value={lang} onChange={(e) => setLang(e.target.value)}>
          {LANGS.map(([v, l]) => (<option key={v} value={v}>{l}</option>))}
        </select>
      </div>
      <StepError error={error} />
      <div className="flex gap-2">
        <button type="button" className="rounded-lg px-4 py-2 text-sm font-semibold text-white/70 hover:text-white" onClick={() => go(2)}>Atrás</button>
        <button type="button" className="vz-auth-primary !w-auto px-6" disabled={pending || niches.length === 0} onClick={() => run(() => saveNiche({ niches, content_language: lang }), () => { onSaved({ niches, lang }); go(4); })}>
          Continuar
        </button>
      </div>
    </div>
  );
}
