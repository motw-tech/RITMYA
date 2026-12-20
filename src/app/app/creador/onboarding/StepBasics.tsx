"use client";
import { useId, useState } from "react";
import { COUNTRIES } from "@/lib/niches";
import { FISCAL_KINDS } from "@/lib/creator/validation";
import { GENDERS } from "@/lib/creator/demographics";
import { saveBasics } from "./actions";
import { StepError, type StepProps } from "./StepShared";
import { LegalLink } from "@/components/LegalLink";

/** Último día de nacimiento con 18 años cumplidos (como en BirthDateForm): el selector no ofrece fechas de menores. */
const MAX_BIRTH = (() => {
  const d = new Date();
  d.setFullYear(d.getFullYear() - 18);
  return d.toISOString().slice(0, 10);
})();

/** Lo guardado del paso 1 (ciudad, fecha de nacimiento y género: reunión del 13/11/2026; la fecha sustituye a la casilla de los 18). */
export type Basics = { name: string; country: string; fiscalKind: string; city: string; birthDate: string; gender: string };

export function StepBasics({ pending, error, run, go, initial, termsRequired = false, onSaved }: StepProps & { initial: Basics; termsRequired?: boolean; onSaved: (v: Basics) => void }) {
  const id = useId();
  const [name, setName] = useState(initial.name);
  const [fiscalKind, setFiscalKind] = useState(initial.fiscalKind);
  const [city, setCity] = useState(initial.city);
  const [birthDate, setBirthDate] = useState(initial.birthDate);
  const [gender, setGender] = useState(initial.gender);
  const [terms, setTerms] = useState(false);
  const [country, setCountry] = useState(COUNTRIES.some(([c]) => c === initial.country) ? initial.country : "ES");
  return (
    <div className="space-y-4 @3xl:space-y-6">
      <div>
        <h1 className="au-title font-display text-2xl font-extrabold uppercase tracking-tight">Cuéntanos quién eres</h1>
        <p className="au-muted mt-1 hidden text-sm @3xl:block">Así te llegan campañas que encajan contigo. Los artistas buscan creadores por ciudad, edad y género.</p>
      </div>
      {/* Web ancha: dos tarjetas (tus datos | cómo cobras). En la app y en móvil, una columna como siempre. */}
      <div className="grid gap-4 @3xl:grid-cols-2 @3xl:items-start @3xl:gap-5">
        <section className="au-card space-y-4" aria-label="Sobre ti">
          <h2 className="au-card-title hidden @3xl:block">Sobre ti</h2>
          <div>
            <label className="au-label mb-1.5 block text-sm font-semibold" htmlFor={`${id}-name`}>Nombre con el que te verán los artistas</label>
            <input id={`${id}-name`} className="vz-auth-input" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoComplete="name" />
          </div>
          <div className="grid gap-4 @3xl:grid-cols-2">
            <div>
              <label className="au-label mb-1.5 block text-sm font-semibold" htmlFor={`${id}-country`}>País</label>
              <select id={`${id}-country`} className="vz-auth-input" value={country} onChange={(e) => setCountry(e.target.value)}>
                {COUNTRIES.map(([v, l]) => (<option key={v} value={v}>{l}</option>))}
              </select>
            </div>
            <div>
              <label className="au-label mb-1.5 block text-sm font-semibold" htmlFor={`${id}-city`}>Ciudad</label>
              <input id={`${id}-city`} required className="vz-auth-input" value={city} onChange={(e) => setCity(e.target.value)} maxLength={80} autoComplete="address-level2" placeholder="Madrid" />
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="au-label mb-1.5 block text-sm font-semibold" htmlFor={`${id}-birth`}>Fecha de nacimiento</label>
              <input id={`${id}-birth`} type="date" required className="vz-auth-input" value={birthDate} onChange={(e) => setBirthDate(e.target.value)} min="1900-01-01" max={MAX_BIRTH} autoComplete="bday" />
              <p className="au-muted mt-1 text-xs text-white/45">Tienes que tener 18 años o más.</p>
            </div>
            <div>
              <label className="au-label mb-1.5 block text-sm font-semibold" htmlFor={`${id}-gender`}>Género</label>
              <select id={`${id}-gender`} required className="vz-auth-input" value={gender} onChange={(e) => setGender(e.target.value)}>
                <option value="" disabled>Elige una opción</option>
                {GENDERS.map(([v, l]) => (<option key={v} value={v}>{l}</option>))}
              </select>
            </div>
          </div>
        </section>
        <section className="au-card space-y-4" aria-label="Cómo cobras">
          <fieldset>
            <legend className="au-label au-card-title mb-1.5 block text-sm font-semibold @3xl:mb-3">¿Cómo cobras?</legend>
            <div className="grid gap-2 sm:grid-cols-3 @3xl:grid-cols-1">
              {FISCAL_KINDS.map(([v, l, hint]) => (
                <label key={v} data-on={fiscalKind === v} className={`au-option cursor-pointer rounded-xl border px-3 py-2 text-sm has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-brand ${fiscalKind === v ? "border-brand bg-brand/10" : "border-white/15 hover:border-white/30"}`}>
                  <input type="radio" name={`${id}-fiscal`} value={v} checked={fiscalKind === v} onChange={() => setFiscalKind(v)} className="sr-only" />
                  <span className="block font-semibold">{l}</span>
                  <span className="au-option-hint block text-xs text-white/55">{hint}</span>
                </label>
              ))}
            </div>
            <p className="au-muted mt-1.5 text-xs text-white/45 @3xl:mt-3">Los datos para cobrar (NIF e IBAN) te los pedimos cuando retires tu dinero. Te pagamos por transferencia: a Revolut, gratis. Si eres particular, sin factura.</p>
          </fieldset>
          {/* Solo si aún no los ha aceptado (alta con Apple, Google o Discord): así no hay una pantalla aparte antes. */}
          {termsRequired && (
            <label className="flex items-start gap-2 text-sm text-white/80">
              <input id={`${id}-terms`} type="checkbox" required className="mt-1 shrink-0 accent-[var(--brand)]" checked={terms} onChange={(e) => setTerms(e.target.checked)} />
              <span>
                Acepto los{" "}
                <LegalLink section="terminos" className="au-link underline hover:text-white">
                  términos
                </LegalLink>{" "}
                y la{" "}
                <LegalLink section="privacidad" className="au-link underline hover:text-white">
                  política de privacidad
                </LegalLink>
                .
              </span>
            </label>
          )}
        </section>
      </div>
      <StepError error={error} />
      <div className="flex gap-2 @3xl:justify-end">
        <button type="button" className="vz-auth-primary !w-auto px-6 @3xl:min-w-48" disabled={pending} onClick={() => {
          // UI-13: el botón no se desactiva sin decir por qué; al pulsar se marca el primer campo que falta o no vale.
          for (const f of ["city", "birth", "gender", ...(termsRequired ? ["terms"] : [])]) {
            const el = document.getElementById(`${id}-${f}`) as HTMLInputElement | HTMLSelectElement | null;
            if (el && !el.checkValidity()) {
              el.reportValidity();
              el.focus();
              return;
            }
          }
          if (!city.trim()) return;
          run(() => saveBasics({ display_name: name, country, fiscal_kind: fiscalKind, city, birth_date: birthDate, gender, terms: termsRequired && terms }), () => { onSaved({ name, country, fiscalKind, city, birthDate, gender }); go(2); });
        }}>
          {pending ? "Guardando…" : "Continuar"}
        </button>
      </div>
    </div>
  );
}
