"use client";
import { useId, useState } from "react";
import { COUNTRIES } from "@/lib/niches";
import { FISCAL_KINDS } from "@/lib/creator/validation";
import { saveBasics } from "./actions";
import { StepError, type StepProps } from "./StepShared";

export function StepBasics({ pending, error, run, go, initial, onSaved }: StepProps & { initial: { name: string; country: string; fiscalKind: string }; onSaved: (v: { name: string; country: string; fiscalKind: string }) => void }) {
  const id = useId();
  const [name, setName] = useState(initial.name);
  const [fiscalKind, setFiscalKind] = useState(initial.fiscalKind);
  const [adult, setAdult] = useState(false);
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
      <fieldset>
        <legend className="mb-1.5 block text-sm font-semibold">¿Cómo cobras?</legend>
        <div className="grid gap-2 sm:grid-cols-3">
          {FISCAL_KINDS.map(([v, l, hint]) => (
            <label key={v} className={`cursor-pointer rounded-xl border px-3 py-2 text-sm ${fiscalKind === v ? "border-brand bg-brand/10" : "border-white/15 hover:border-white/30"}`}>
              <input type="radio" name={`${id}-fiscal`} value={v} checked={fiscalKind === v} onChange={() => setFiscalKind(v)} className="sr-only" />
              <span className="block font-semibold">{l}</span>
              <span className="block text-xs text-white/55">{hint}</span>
            </label>
          ))}
        </div>
        <p className="mt-1.5 text-xs text-white/45">Los datos para cobrar (NIF, IBAN o PayPal…) te los pedimos cuando retires tu dinero. Si eres particular, te pagamos por PayPal.</p>
      </fieldset>
      <label className="flex items-start gap-2 text-sm text-white/80">
        <input type="checkbox" className="mt-1 accent-[var(--brand)]" checked={adult} onChange={(e) => setAdult(e.target.checked)} />
        <span>Confirmo que tengo 18 años o más.</span>
      </label>
      <StepError error={error} />
      <button type="button" className="vz-auth-primary !w-auto px-6" disabled={pending || !adult} onClick={() => run(() => saveBasics({ display_name: name, country, fiscal_kind: fiscalKind, adult }), () => { onSaved({ name, country, fiscalKind }); go(2); })}>
        {pending ? "Guardando…" : "Continuar"}
      </button>
    </div>
  );
}
