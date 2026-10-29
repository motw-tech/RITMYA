"use client";
import { useState, useTransition } from "react";
import type { ClosingContent } from "@/lib/config";
import { saveClosing } from "../_shared/portada-actions";

export function ClosingForm({ initial }: { initial: ClosingContent }) {
  const [c, setC] = useState(initial);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const f = (k: keyof ClosingContent) => ({ value: String(c[k]), onChange: (e: React.ChangeEvent<HTMLInputElement>) => setC({ ...c, [k]: e.target.value }) });
  return (
    <div className="space-y-4">
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={c.enabled} onChange={(e) => setC({ ...c, enabled: e.target.checked })} />
        Mostrar la banda de cierre
      </label>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <label className="label">Titular</label>
          <input className="input" {...f("title")} />
        </div>
        <div className="sm:col-span-2">
          <label className="label">Texto</label>
          <input className="input" {...f("text")} />
        </div>
        <div>
          <label className="label">Botón principal, texto</label>
          <input className="input" {...f("primary_label")} />
        </div>
        <div>
          <label className="label">Botón principal, enlace</label>
          <input className="input" {...f("primary_href")} />
        </div>
        <div>
          <label className="label">Botón secundario, texto (vacío = sin botón)</label>
          <input className="input" {...f("secondary_label")} />
        </div>
        <div>
          <label className="label">Botón secundario, enlace</label>
          <input className="input" {...f("secondary_href")} />
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          className="btn-primary"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const r = await saveClosing(c);
              setMsg(r.ok ? { ok: true, text: "Guardado. Ya se ve en la home." } : { ok: false, text: r.error ?? "Error" });
            })
          }
        >
          {pending ? "Guardando…" : "Guardar cierre"}
        </button>
        {msg && <p className={`text-sm ${msg.ok ? "text-ok" : "text-danger"}`}>{msg.text}</p>}
      </div>
    </div>
  );
}
