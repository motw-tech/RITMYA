"use client";
import { useActionState, useId, useState } from "react";
import { keepOnSubmit } from "@/lib/keep-form";
import { AUDIENCE_COUNTRIES, formatNumber } from "@/lib/pricing";
import type { ActionState } from "@/lib/action-state";
import { FieldError, FormMsg, fieldA11y } from "@/components/app/FormMsg";
import { ConfirmButton } from "@/components/app/ConfirmButton";
import { reviewStats } from "../dinero/actions";

export type Audience = { views_30d?: number; female_pct?: number; male_pct?: number; ages?: Record<string, number>; countries?: Record<string, number> } | null;

const AGES: [string, string, string][] = [["age_13_17", "13–17 %", "13-17"], ["age_18_24", "18–24 %", "18-24"], ["age_25_34", "25–34 %", "25-34"], ["age_35_44", "35–44 %", "35-44"], ["age_45", "45+ %", "45+"]];

/**
 * Revisión de una grabación de estadísticas (#164, #166, #176): las cifras llegan prerrellenadas (las de esta
 * grabación si ya se revisó, si no las de la última revisión del creador y las views de su cuenta), con límites en
 * cada campo; la audiencia principal viene en «no cambiar»; rechazar no toca la audiencia guardada.
 */
export function StatsReviewForm({ id, status, adminNote, audience, prefillFrom, audienceCountry, accountMedian, hasTiktok, period, readOnly = false }: { id: string; status: string; adminNote: string; audience: Audience; prefillFrom?: string; audienceCountry: string; accountMedian: number | null; hasTiktok: boolean; period?: { start: string | null; end: string | null }; readOnly?: boolean }) {
  const [state, action, pending] = useActionState(reviewStats, {} as ActionState);
  const uid = useId();
  const a = audience ?? {};
  const ages = a.ages ?? {};
  const countries = a.countries ? Object.entries(a.countries).map(([k, v]) => `${k} ${v}`).join(", ") : "";
  const [apply, setApply] = useState(false);
  const [median, setMedian] = useState(accountMedian != null ? String(accountMedian) : "");
  const [localErr, setLocalErr] = useState<string | null>(null);
  const f = (name: string) => ({ id: `${uid}-${name}`, name, ...fieldA11y(state, name) });
  const current = AUDIENCE_COUNTRIES.find(([c]) => c === audienceCountry)?.[1] ?? audienceCountry;
  return (
    <form
      onSubmit={(e) => {
        // «Aplicar views» marcado con el campo vacío no aplicaría nada sin decirlo: se avisa antes de enviar.
        const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
        if (apply && !median.trim() && submitter?.value === "reviewed") {
          e.preventDefault();
          setLocalErr("Escribe las mediana de views por vídeo o desmarca «Aplicar views a la cuenta».");
          return;
        }
        setLocalErr(null);
        keepOnSubmit(action)(e);
      }}
      className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-4"
      noValidate
    >
      <input type="hidden" name="id" value={id} />
      {/* readOnly: admin sin «Gestionar campañas, creadores y vinculaciones» (ve las cifras, no las guarda). */}
      <fieldset disabled={readOnly} className="contents">
      {prefillFrom && <p className="rounded-lg bg-brand-soft/60 px-3 py-2 sm:col-span-4">Prerrellenado con {prefillFrom}. Compáralo con la grabación y corrige lo que haya cambiado.</p>}
      <div>
        <label className="label" htmlFor={`${uid}-period_start`}>Periodo: desde</label>
        <input {...f("period_start")} type="date" className="input" defaultValue={period?.start ?? ""} />
      </div>
      <div>
        <label className="label" htmlFor={`${uid}-period_end`}>Hasta</label>
        <input {...f("period_end")} type="date" className="input" defaultValue={period?.end ?? ""} />
        <FieldError state={state} name="period_end" />
      </div>
      <p className="help self-end sm:col-span-2">Si lo dejas vacío, se guardan los 30 días anteriores a la subida.</p>
      <div>
        <label className="label" htmlFor={`${uid}-views_30d`}>Views 30 días</label>
        <input {...f("views_30d")} type="number" min={0} step={1} className="input" defaultValue={a.views_30d ?? ""} />
        <FieldError state={state} name="views_30d" />
      </div>
      <div>
        <label className="label" htmlFor={`${uid}-female_pct`}>Mujeres %</label>
        <input {...f("female_pct")} type="number" min={0} max={100} step={0.1} className="input" defaultValue={a.female_pct ?? ""} />
      </div>
      <div>
        <label className="label" htmlFor={`${uid}-male_pct`}>Hombres %</label>
        <input {...f("male_pct")} type="number" min={0} max={100} step={0.1} className="input" defaultValue={a.male_pct ?? ""} />
        <FieldError state={state} name="male_pct" />
      </div>
      <div>
        <label className="label" htmlFor={`${uid}-audience_country`}>Audiencia principal (ahora: {current || "—"})</label>
        <select {...f("audience_country")} className="input" defaultValue="">
          <option value="">(no cambiar)</option>
          {AUDIENCE_COUNTRIES.map(([c, l]) => (<option key={c} value={c}>{l}</option>))}
        </select>
      </div>
      {AGES.map(([n, l, key]) => (
        <div key={n}>
          <label className="label" htmlFor={`${uid}-${n}`}>{l}</label>
          <input {...f(n)} type="number" min={0} max={100} step={0.1} className="input" defaultValue={ages[key] ?? ""} />
          {n === "age_45" && <FieldError state={state} name="age_45" />}
        </div>
      ))}
      <div className="sm:col-span-3">
        <label className="label" htmlFor={`${uid}-countries`}>Países (código o nombre y %, separados por comas)</label>
        <input {...f("countries")} className="input" defaultValue={countries} placeholder="ES 62, MX 12, AR 8" />
        <FieldError state={state} name="countries" />
      </div>
      <div className="rounded-lg border border-border p-2 sm:col-span-4">
        <label className="flex items-center gap-2" htmlFor={`${uid}-apply`}>
          <input id={`${uid}-apply`} type="checkbox" name="apply_to_account" value="1" checked={apply} onChange={(e) => setApply(e.target.checked)} disabled={!hasTiktok} />
          Aplicar views a la cuenta de TikTok y recalcular el precio sugerido{!hasTiktok ? " (no tiene cuenta de TikTok)" : ""}
        </label>
        {apply && (
          <div className="mt-2 max-w-xs">
            <label className="label" htmlFor={`${uid}-account_median`}>Mediana de views por vídeo (ahora {accountMedian != null ? formatNumber(accountMedian) : "sin dato"})</label>
            <input {...f("account_median")} type="number" min={0} step={1} className="input" value={median} onChange={(e) => setMedian(e.target.value)} required aria-invalid={localErr || state.fieldErrors?.account_median ? true : undefined} />
            <FieldError state={state} name="account_median" />
            {localErr && <p role="alert" className="mt-1 text-xs text-danger">{localErr}</p>}
          </div>
        )}
      </div>
      <div className="sm:col-span-4">
        <label className="label" htmlFor={`${uid}-admin_note`}>Nota para el creador</label>
        <input {...f("admin_note")} className="input" defaultValue={adminNote} maxLength={300} placeholder="Al revisar es opcional. Para rechazar es obligatoria: dile qué volver a grabar." />
        <FieldError state={state} name="admin_note" />
      </div>
      </fieldset>
      {!readOnly && (
        <>
          <div className="flex flex-wrap items-center gap-2 sm:col-span-4">
            <button name="status" value="reviewed" className="btn-primary text-xs" disabled={pending}>Guardar y marcar revisado</button>
            <ConfirmButton label="Rechazar (pedir otra)" name="status" value="rejected" danger className="btn-secondary text-xs" pending={pending} confirmLabel="Sí, rechazar" effect="Le pedimos otra grabación por correo con la nota como motivo (obligatoria). La audiencia guardada no cambia." />
            {status !== "pending" && <button name="status" value="pending" className="btn-ghost text-xs" disabled={pending}>Volver a pendiente</button>}
          </div>
          <FormMsg state={state} className="sm:col-span-4" />
        </>
      )}
    </form>
  );
}
