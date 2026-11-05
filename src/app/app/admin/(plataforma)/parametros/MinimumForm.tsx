"use client";
import { useId, useState, useTransition } from "react";
import type { ActionState } from "@/lib/action-state";
import type { CreatorMinimum } from "@/lib/creator/minimum";
import { FormMsg } from "@/components/app/FormMsg";
import { saveCreatorMinimum } from "./minimum-actions";

const FIELDS: { k: keyof CreatorMinimum; label: string; help: string }[] = [
  { k: "min_followers", label: "Seguidores mínimos en TikTok", help: "Los que lee la medición automática de su cuenta." },
  { k: "min_avg_views", label: "Mediana de views mínima (últimos 30 días)", help: "La misma mediana de views por vídeo con la que se calcula el precio sugerido." },
];

/** Mínimo para entrar como creador (solo TikTok por ahora). Vaciar un campo no envía 0 (#167). */
export function MinimumForm({ initial, version: initialVersion }: { initial: CreatorMinimum; version: string | null }) {
  const id = useId();
  const [v, setV] = useState<Record<keyof CreatorMinimum, string>>({ min_followers: String(initial.min_followers), min_avg_views: String(initial.min_avg_views) });
  const [version, setVersion] = useState(initialVersion);
  const [state, setState] = useState<ActionState>({});
  const [pending, start] = useTransition();
  const e = state.fieldErrors ?? {};
  const toNumber = (s: string) => (s.trim() === "" ? null : Number(s.replace(",", ".")));
  const save = () =>
    start(async () => {
      const r = await saveCreatorMinimum({ min_followers: toNumber(v.min_followers), min_avg_views: toNumber(v.min_avg_views) }, version);
      if (r.ok && r.version !== undefined) setVersion(r.version);
      setState(r);
    });
  return (
    <div>
      <div className="grid gap-4 sm:grid-cols-2">
        {FIELDS.map((f) => (
          <div key={f.k}>
            <label className="label" htmlFor={`${id}-${f.k}`}>{f.label}</label>
            <input id={`${id}-${f.k}`} type="number" min={0} step={1} className="input" value={v[f.k]} onChange={(ev) => setV((x) => ({ ...x, [f.k]: ev.target.value }))} aria-invalid={e[f.k] ? true : undefined} aria-describedby={e[f.k] ? `${id}-${f.k}-err` : undefined} />
            {e[f.k] && <p id={`${id}-${f.k}-err`} className="mt-1 text-xs text-danger">{e[f.k]}</p>}
            <p className="help">{f.help}</p>
          </div>
        ))}
      </div>
      <p className="help mt-3">Solo cuenta TikTok: Instagram y YouTube ni suman ni bloquean. Sin llegar, el creador no puede enviar su perfil a revisión; aprobarlo igualmente pide el motivo y queda registrado. Los creadores ya aprobados no cambian.</p>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button type="button" className="btn-primary" onClick={save} disabled={pending}>{pending ? "Guardando…" : "Guardar mínimo"}</button>
        <FormMsg state={state} okText="Guardado." />
      </div>
    </div>
  );
}
