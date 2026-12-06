"use client";
import { useId, useState } from "react";
import { ARTIST_NAME_MAX, artistLabel, artistSuggestions, foldText, normalizeArtist } from "@/lib/niches";

/**
 * Artistas que usa el creador (C15 de la auditoría de Joan, 06/12/2026): buscador sobre la lista y, si no está, se
 * escribe a mano. Los elegidos salen arriba con su ×; debajo, las sugerencias que encajan con lo escrito y «Añadir
 * "…"» para uno que no está en la lista. Intro añade la primera sugerencia (o lo escrito). Lo usan el alta (variante
 * `auth`) y Cuenta (`panel`).
 */
export function ArtistPicker({ value, onChange, max, legend, variant = "panel", disabled }: { value: string[]; onChange: (v: string[]) => void; max: number; legend: string; variant?: "panel" | "auth"; disabled?: boolean }) {
  const id = useId();
  const [q, setQ] = useState("");
  const full = value.length >= max;
  const matches = artistSuggestions(q, value);
  const typed = normalizeArtist(q);
  // «Añadir "Quevedo"» solo si lo escrito no es ya uno de la lista ni uno elegido.
  const canAddTyped = !!typed && !matches.some(([k]) => k === typed) && !value.some((v) => foldText(v) === foldText(typed));
  const add = (v: string) => {
    if (full || value.some((x) => foldText(x) === foldText(v))) return;
    onChange([...value, v]);
    setQ("");
  };
  const auth = variant === "auth";
  const chip = (on: boolean) =>
    auth
      ? `au-chip rounded-full border px-3 py-1.5 text-sm transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${on ? "border-brand bg-brand text-on-brand" : "border-white/20 text-white/80 hover:border-brand disabled:cursor-not-allowed disabled:opacity-40"}`
      : "vz-app-chip";
  return (
    <fieldset disabled={disabled}>
      <legend className={auth ? "au-label mb-1.5 flex w-full items-center justify-between text-sm font-semibold @3xl:mb-3" : "label flex w-full items-center justify-between"}>
        <span>{legend}</span>
        <span className={`ml-2 text-xs font-normal ${full ? (auth ? "au-link text-brand" : "text-brand-ink") : auth ? "au-muted text-dim" : "text-muted"}`}>{value.length}/{max}</span>
      </legend>
      {value.length > 0 && (
        <ul className="mb-2 flex flex-wrap gap-2" aria-label="Artistas elegidos">
          {value.map((v) => (
            <li key={v}>
              <button type="button" className={chip(true)} data-on={true} aria-pressed={true} aria-label={`Quitar ${artistLabel(v)}`} onClick={() => onChange(value.filter((x) => x !== v))}>
                {artistLabel(v)} <span aria-hidden="true">×</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {!full && (
        <>
          <label htmlFor={`${id}-q`} className="sr-only">Buscar o escribir un artista</label>
          <input
            id={`${id}-q`}
            type="search"
            className={auth ? "vz-auth-input" : "input"}
            placeholder="Busca o escribe un artista"
            value={q}
            maxLength={ARTIST_NAME_MAX}
            autoComplete="off"
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              e.preventDefault();
              if (matches.length && q.trim()) add(matches[0][0]);
              else if (canAddTyped && typed) add(typed);
            }}
            aria-describedby={`${id}-help`}
          />
          <p id={`${id}-help`} className={auth ? "au-muted mt-1 text-xs text-dim" : "help"}>Elige de la lista o escribe el nombre si no está.</p>
          <div className="mt-2 flex flex-wrap gap-2" aria-live="polite">
            {canAddTyped && typed && (
              <button type="button" className={chip(false)} data-on={false} aria-pressed={false} onClick={() => add(typed)}>
                + Añadir «{typed}»
              </button>
            )}
            {matches.map(([k, l]) => (
              <button key={k} type="button" className={chip(false)} data-on={false} aria-pressed={false} onClick={() => add(k)}>
                {l}
              </button>
            ))}
          </div>
        </>
      )}
    </fieldset>
  );
}
