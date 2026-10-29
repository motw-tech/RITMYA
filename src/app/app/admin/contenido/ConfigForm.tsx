"use client";
import { useActionState } from "react";
import { saveConfig, type ConfigState } from "./actions";

export function ConfigForm({ configKey, initial }: { configKey: string; initial: string }) {
  const [state, action, pending] = useActionState(saveConfig, {} as ConfigState);
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="key" value={configKey} />
      <textarea name="value" className="input min-h-40 font-mono text-xs" defaultValue={initial} spellCheck={false} />
      <div className="flex items-center gap-3">
        <button className="btn-secondary" disabled={pending}>{pending ? "Guardando…" : "Guardar"}</button>
        {state.error && <p className="text-sm text-danger">{state.error}</p>}
        {state.ok && <p className="text-sm text-ok">Guardado.</p>}
      </div>
    </form>
  );
}
