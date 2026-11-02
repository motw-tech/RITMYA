"use client";
import { useActionState } from "react";
import { AUDIENCE_COUNTRIES } from "@/lib/pricing";
import { reviewStats, type AdminState } from "../dinero/actions";

type Audience = { views_30d?: number; female_pct?: number; male_pct?: number; ages?: Record<string, number>; countries?: Record<string, number> } | null;

export function StatsReviewForm({ id, status, adminNote, audience, audienceCountry }: { id: string; status: string; adminNote: string; audience: Audience; audienceCountry: string }) {
  const [state, action, pending] = useActionState(reviewStats, {} as AdminState);
  const a = audience ?? {};
  const ages = a.ages ?? {};
  const countries = a.countries ? Object.entries(a.countries).map(([k, v]) => `${k} ${v}`).join(", ") : "";
  return (
    <form action={action} className="grid gap-2 text-xs sm:grid-cols-4">
      <input type="hidden" name="id" value={id} />
      <label className="block"><span className="label">Views 30 días</span><input name="views_30d" type="number" className="input" defaultValue={a.views_30d ?? ""} /></label>
      <label className="block"><span className="label">Mujeres %</span><input name="female_pct" type="number" step="0.1" className="input" defaultValue={a.female_pct ?? ""} /></label>
      <label className="block"><span className="label">Hombres %</span><input name="male_pct" type="number" step="0.1" className="input" defaultValue={a.male_pct ?? ""} /></label>
      <label className="block"><span className="label">Audiencia principal</span>
        <select name="audience_country" className="input" defaultValue={audienceCountry}>
          <option value="">(no cambiar)</option>
          {AUDIENCE_COUNTRIES.map(([c, l]) => (<option key={c} value={c}>{l}</option>))}
        </select>
      </label>
      {[["age_13_17", "13–17 %"], ["age_18_24", "18–24 %"], ["age_25_34", "25–34 %"], ["age_35_44", "35–44 %"], ["age_45", "45+ %"]].map(([n, l]) => (
        <label key={n} className="block"><span className="label">{l}</span><input name={n} type="number" step="0.1" className="input" defaultValue={ages[l.replace(" %", "").replace("–", "-")] ?? ""} /></label>
      ))}
      <label className="block sm:col-span-3"><span className="label">Países (código y %, separados por comas)</span><input name="countries" className="input" defaultValue={countries} placeholder="ES 62, MX 12, AR 8" /></label>
      <label className="block sm:col-span-4"><span className="label">Nota para el creador</span><input name="admin_note" className="input" defaultValue={adminNote} placeholder="Opcional. Si la rechazas, dile qué grabar." /></label>
      <div className="flex flex-wrap items-center gap-2 sm:col-span-4">
        <button name="status" value="reviewed" className="btn-primary text-xs" disabled={pending}>Guardar y marcar revisado</button>
        <button name="status" value="rejected" className="btn-secondary text-xs text-danger" disabled={pending}>Rechazar (pedir otra)</button>
        {status !== "pending" && <button name="status" value="pending" className="btn-ghost text-xs" disabled={pending}>Volver a pendiente</button>}
        {state.error && <span className="text-danger">{state.error}</span>}
        {state.ok && <span className="text-ok">Hecho. {state.info}</span>}
      </div>
    </form>
  );
}
