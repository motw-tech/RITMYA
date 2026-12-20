"use client";
import { useId, useState, useTransition } from "react";
import type { ActionState } from "@/lib/action-state";
import { FormMsg } from "@/components/app/FormMsg";
import { saveAppUpdate } from "./app-actions";

/** Build mínima de la app: las builds anteriores ven «Hay una versión nueva de la app» arriba del panel. */
export function AppUpdateForm({ initial, version: initialVersion }: { initial: number | null; version: string | null }) {
  const id = useId();
  const [value, setValue] = useState(initial === null ? "" : String(initial));
  const [version, setVersion] = useState(initialVersion);
  const [state, setState] = useState<ActionState>({});
  const [pending, start] = useTransition();
  const err = state.fieldErrors?.min_build;
  const save = () =>
    start(async () => {
      const t = value.trim();
      const r = await saveAppUpdate(t === "" ? null : Number(t), version);
      if (r.ok && r.version !== undefined) setVersion(r.version);
      setState(r);
    });
  return (
    <div>
      <label className="label" htmlFor={`${id}-min`}>Build mínima</label>
      <input id={`${id}-min`} className="input max-w-32" inputMode="numeric" value={value} placeholder="Sin aviso" onChange={(e) => setValue(e.target.value)} aria-invalid={err ? true : undefined} aria-describedby={err ? `${id}-err` : undefined} />
      {err && <p id={`${id}-err`} className="mt-1 text-xs text-danger">{err}</p>}
      <p className="help mt-2">Es el número de «RitmyaApp/N» de la app (no la versión de la tienda). Súbelo solo cuando la build nueva ya esté publicada en la App Store y en Google Play. El botón «Actualizar» usa los enlaces de las tiendas de Web → Menú; vacío, sin aviso.</p>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button type="button" className="btn-primary" onClick={save} disabled={pending}>{pending ? "Guardando…" : "Guardar"}</button>
        <FormMsg state={state} okText="Guardado." />
      </div>
    </div>
  );
}
