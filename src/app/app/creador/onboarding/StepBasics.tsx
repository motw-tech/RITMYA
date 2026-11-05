"use client";
import { useId, useState } from "react";
import { COUNTRIES } from "@/lib/niches";
import { saveBasics } from "./actions";
import { StepError, type StepProps } from "./StepShared";

export function StepBasics({ pending, error, run, go, initial, onSaved }: StepProps & { initial: { name: string; country: string }; onSaved: (v: { name: string; country: string }) => void }) {
  const id = useId();
  const [name, setName] = useState(initial.name);
  const [country, setCountry] = useState(COUNTRIES.some(([c]) => c === initial.country) ? initial.country : "ES");
  return (
    <div className="space-y-4">
      <h1 className="font-display text-2xl font-extrabold uppercase tracking-tight">Cuéntanos quién eres</h1>
      <div>
        <label className="mb-1.5 block text-sm font-semibold" htmlFor={`${id}-name`}>Nombre con el que te verán los artistas</label>
        <input id={`${id}-name`} className="vz-auth-input" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoComplete="name" />
      </div>
      <div>
        <label className="mb-1.5 block text-sm font-semibold" htmlFor={`${id}-country`}>País</label>
        <select id={`${id}-country`} className="vz-auth-input" value={country} onChange={(e) => setCountry(e.target.value)}>
          {COUNTRIES.map(([v, l]) => (<option key={v} value={v}>{l}</option>))}
        </select>
      </div>
      <StepError error={error} />
      <button type="button" className="vz-auth-primary !w-auto px-6" disabled={pending} onClick={() => run(() => saveBasics({ display_name: name, country }), () => { onSaved({ name, country }); go(2); })}>
        {pending ? "Guardando…" : "Continuar"}
      </button>
    </div>
  );
}
