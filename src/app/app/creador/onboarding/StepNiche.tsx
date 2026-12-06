"use client";
import { useId, useState } from "react";
import { LANGS, MAX_FAVORITE_ARTISTS, MAX_NICHES, NICHES, knownArtists, knownNiches } from "@/lib/niches";
import { ArtistPicker } from "@/components/app/creator/ArtistPicker";
import { saveNiche } from "./actions";
import { StepError, type StepProps } from "./StepShared";

export interface NicheValue {
  niches: string[];
  lang: string;
  artists: string[];
}

/** Burbujas que se marcan con un clic, con un máximo (las demás se apagan al llegar a él). */
function Bubbles({ options, value, max, onChange, legend }: { options: readonly (readonly [string, string])[]; value: string[]; max: number; onChange: (v: string[]) => void; legend: string }) {
  return (
    <fieldset>
      <legend className="au-label mb-1.5 flex w-full items-center justify-between text-sm font-semibold @3xl:mb-3">
        <span>{legend}</span>
        <span className={`text-xs font-normal ${value.length >= max ? "au-link text-brand" : "au-muted text-dim"}`}>{value.length}/{max} elegidos</span>
      </legend>
      <div className="flex flex-wrap gap-2">
        {options.map(([v, l]) => {
          const on = value.includes(v);
          return (
            <button key={v} type="button" aria-pressed={on} disabled={!on && value.length >= max} onClick={() => onChange(on ? value.filter((x) => x !== v) : value.length < max ? [...value, v] : value)} className={`au-chip rounded-full border px-3 py-1.5 text-sm transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${on ? "border-brand bg-brand text-on-brand" : "border-white/20 text-white/80 hover:border-brand disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-white/20"}`}>
              {l}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

/** Paso 3 (16/11/2026): qué tipo de sonidos usa (hasta 2) e idioma. Se guarda junto con los artistas del paso 4. */
export function StepSounds({ go, value, onChange }: Pick<StepProps, "go"> & { value: NicheValue; onChange: (v: NicheValue) => void }) {
  const id = useId();
  const [niches, setNiches] = useState<string[]>(knownNiches(value.niches));
  const [lang, setLang] = useState(LANGS.some(([v]) => v === value.lang) ? value.lang : "es");
  return (
    <div className="space-y-5 @3xl:space-y-6">
      <div>
        <h1 className="au-title font-display text-2xl font-extrabold uppercase tracking-tight">Tus sonidos</h1>
        <p className="au-muted mt-1 text-sm text-white/65">Para saber con qué canciones encajas. Dos clics y listo.</p>
      </div>
      {/* Web ancha: sonidos | idioma, en dos tarjetas. En la app, uno debajo del otro. */}
      <div className="grid gap-5 @3xl:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)] @3xl:items-start">
        <section className="au-card">
          <Bubbles legend="¿Qué tipo de sonidos usas en tu contenido?" options={NICHES} value={niches} max={MAX_NICHES} onChange={setNiches} />
        </section>
        <section className="au-card">
          <label className="au-label mb-1.5 block text-sm font-semibold @3xl:mb-3" htmlFor={`${id}-lang`}>Idioma de tu contenido</label>
          <select id={`${id}-lang`} className="vz-auth-input" value={lang} onChange={(e) => setLang(e.target.value)}>
            {LANGS.map(([v, l]) => (<option key={v} value={v}>{l}</option>))}
          </select>
        </section>
      </div>
      <div className="flex gap-2 @3xl:justify-end">
        <button type="button" className="au-back rounded-lg px-4 py-2 text-sm font-semibold text-white/70 hover:text-white" onClick={() => go(2)}>Atrás</button>
        <button type="button" className="vz-auth-primary !w-auto px-6 @3xl:min-w-48" disabled={niches.length === 0} onClick={() => { onChange({ ...value, niches, lang }); go(4); }}>
          Continuar
        </button>
      </div>
    </div>
  );
}

/** Paso 4 (16/11/2026): artistas que suele usar (de 1 a 4, de la lista o escritos). Guarda sonidos, idioma y artistas. */
export function StepArtists({ pending, error, run, go, value, onSaved }: StepProps & { value: NicheValue; onSaved: (v: NicheValue) => void }) {
  const [artists, setArtists] = useState<string[]>(knownArtists(value.artists));
  return (
    <div className="space-y-5 @3xl:space-y-6">
      <div>
        <h1 className="au-title font-display text-2xl font-extrabold uppercase tracking-tight">Tus artistas</h1>
        <p className="au-muted mt-1 text-sm text-white/65">Los que más usas en tus vídeos. Elige al menos uno.</p>
      </div>
      <section className="au-card">
        {/* Buscador o texto libre (C15 de la auditoría de Joan): la lista de antes se quedaba corta. */}
        <ArtistPicker legend="¿Qué artistas sueles usar?" variant="auth" value={artists} max={MAX_FAVORITE_ARTISTS} onChange={setArtists} />
      </section>
      <StepError error={error} />
      <div className="flex gap-2 @3xl:justify-end">
        <button type="button" className="au-back rounded-lg px-4 py-2 text-sm font-semibold text-white/70 hover:text-white" onClick={() => { onSaved({ ...value, artists }); go(3); }}>Atrás</button>
        <button type="button" className="vz-auth-primary !w-auto px-6 @3xl:min-w-48" disabled={pending || artists.length === 0} onClick={() => run(() => saveNiche({ niches: value.niches, content_language: value.lang, favorite_artists: artists }), () => { onSaved({ ...value, artists }); go(5); })}>
          Continuar
        </button>
      </div>
    </div>
  );
}
