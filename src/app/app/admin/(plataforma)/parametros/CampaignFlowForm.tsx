"use client";
import { useState, useTransition } from "react";
import type { CampaignFlowSettings } from "@/lib/campaign-settings";
import { saveCampaignFlow } from "./flow-actions";

/** Admin → Parámetros: flujo de vídeos (borrador → publicación) y bonus (#291, #289, #178). */
export function CampaignFlowForm({ initial, version: initialVersion, apify }: { initial: CampaignFlowSettings; version: string | null; apify: boolean }) {
  const [v, setV] = useState(initial);
  const [version, setVersion] = useState(initialVersion);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const set = (p: Partial<CampaignFlowSettings>) => setV((x) => ({ ...x, ...p }));
  const num = (k: "publish_days" | "publish_grace_hours" | "bonus_day", label: string, help: string) => (
    <div>
      <label className="label" htmlFor={`flow-${k}`}>{label}</label>
      <input id={`flow-${k}`} type="number" className="input" value={v[k]} onChange={(e) => set({ [k]: Number(e.target.value) })} />
      <p className="help">{help}</p>
    </div>
  );
  return (
    <div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <label className="label" htmlFor="flow-pay_on">Cuándo se abona el vídeo al creador</label>
          <select id="flow-pay_on" className="input" value={v.pay_on} onChange={(e) => set({ pay_on: e.target.value === "publication" ? "publication" : "approval" })}>
            <option value="approval">Al aprobar el borrador (como hasta ahora)</option>
            <option value="publication">Al verificar la publicación</option>
          </select>
          <p className="help">Pendiente de decidir (flujo de campaña). Con «al verificar», el precio queda comprometido en la bolsa al aprobar y se carga al verificar el enlace. Solo afecta a los vídeos que se aprueben a partir del cambio.</p>
        </div>
        {num("publish_days", "Días para publicar tras la aprobación", "Plazo que ven el creador y el artista. Se avisa 24 h antes y al vencer (sin acciones automáticas).")}
        {num("publish_grace_hours", "Margen al verificar la fecha (horas)", "Una publicación un poco tarde no se rechaza sola: pasa a revisión manual.")}
        {num("bonus_day", "Día del cálculo del bonus", "Días desde la publicación. El bonus se paga ese día si el vídeo sigue publicado y llegó al objetivo.")}
        <div>
          <label className="label">Verificación automática</label>
          <label className="mt-2 flex items-center gap-2 text-sm">
            <input type="checkbox" checked={v.auto_verify} onChange={(e) => set({ auto_verify: e.target.checked })} />
            Comprobar los enlaces con Apify
          </label>
          <p className="help">{apify ? "Comprueba que es público, de la cuenta vinculada, con el sound y los hashtags y dentro del plazo. Lo que no se pueda comprobar pasa a revisión manual." : "No hay APIFY_TOKEN: todos los enlaces se revisan a mano."}</p>
        </div>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button
          type="button"
          className="btn-primary"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const r = await saveCampaignFlow(v, version);
              if (r.ok && r.version !== undefined) setVersion(r.version);
              setMsg(r.ok ? { ok: true, text: "Guardado." } : { ok: false, text: r.error ?? "Error" });
            })
          }
        >
          {pending ? "Guardando…" : "Guardar flujo de vídeos"}
        </button>
        {msg && <p className={`text-sm ${msg.ok ? "text-ok" : "text-danger"}`}>{msg.text}</p>}
      </div>
    </div>
  );
}
