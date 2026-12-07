"use client";
import { useId, useState, useTransition } from "react";
import type { ActionState } from "@/lib/action-state";
import type { ServicePrices } from "@/lib/campaign-services";
import { FormMsg } from "@/components/app/FormMsg";
import { saveServicePrices } from "./services-actions";

const FIELDS: { k: keyof ServicePrices; label: string; help: string }[] = [
  { k: "all_fee", label: "Pack completo (€)", help: "Creamos el trend, revisamos los perfiles y aprobamos el contenido, a precio cerrado." },
  { k: "trend_fee", label: "Creamos el trend (€)", help: "Ritmya diseña el trend y escribe la descripción." },
  { k: "review_fee", label: "Revisamos los perfiles y aprobamos el contenido (€)", help: "Ritmya acepta o rechaza a los creadores y aprueba sus vídeos, por un solo precio." },
  { k: "select_fee_per_1000", label: "Solo elegir creadores (€ por cada 1.000 €), campañas antiguas", help: "Ya no se ofrece al artista: solo para campañas que lo tenían contratado." },
  { k: "select_fee_min", label: "Solo elegir creadores: mínimo (€), campañas antiguas", help: "Ya no se ofrece al artista." },
];

/** Precios de los servicios con cuota fija. Vaciar un campo no envía 0 (#167). */
export function ServicesForm({ initial, version: initialVersion }: { initial: ServicePrices; version: string | null }) {
  const id = useId();
  const [v, setV] = useState<Record<keyof ServicePrices, string>>({
    select_fee_per_1000: String(initial.select_fee_per_1000),
    select_fee_min: String(initial.select_fee_min),
    trend_fee: String(initial.trend_fee),
    review_fee: String(initial.review_fee),
    all_fee: String(initial.all_fee),
  });
  const [version, setVersion] = useState(initialVersion);
  const [state, setState] = useState<ActionState>({});
  const [pending, start] = useTransition();
  const e = state.fieldErrors ?? {};
  const toNumber = (s: string) => (s.trim() === "" ? null : Number(s.replace(",", ".")));
  const save = () =>
    start(async () => {
      const r = await saveServicePrices({ select_fee_per_1000: toNumber(v.select_fee_per_1000), select_fee_min: toNumber(v.select_fee_min), trend_fee: toNumber(v.trend_fee), review_fee: toNumber(v.review_fee), all_fee: toNumber(v.all_fee) }, version);
      if (r.ok && r.version !== undefined) setVersion(r.version);
      setState(r);
    });
  return (
    <div>
      <div className="grid gap-4 sm:grid-cols-2">
        {FIELDS.map((f) => (
          <div key={f.k}>
            <label className="label" htmlFor={`${id}-${f.k}`}>{f.label}</label>
            <input id={`${id}-${f.k}`} type="number" min={0} step="0.01" className="input" value={v[f.k]} onChange={(ev) => setV((x) => ({ ...x, [f.k]: ev.target.value }))} aria-invalid={e[f.k] ? true : undefined} aria-describedby={e[f.k] ? `${id}-${f.k}-err` : undefined} />
            {e[f.k] && <p id={`${id}-${f.k}-err`} className="mt-1 text-xs text-danger">{e[f.k]}</p>}
            <p className="help">{f.help}</p>
          </div>
        ))}
      </div>
      <p className="help mt-3">Se suman al presupuesto (no salen de él). El artista los ve al crear la campaña; la cuota se fija al enviarla y se cobra a su saldo cuando Ritmya publica la campaña, una sola vez.</p>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button type="button" className="btn-primary" onClick={save} disabled={pending}>{pending ? "Guardando…" : "Guardar servicios"}</button>
        <FormMsg state={state} okText="Guardado." />
      </div>
    </div>
  );
}
