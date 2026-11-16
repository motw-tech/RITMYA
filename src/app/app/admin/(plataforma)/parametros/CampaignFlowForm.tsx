"use client";
import { useState, useTransition } from "react";
import type { CampaignFlowSettings } from "@/lib/campaign-settings";
import { FLOW_LIMITS } from "@/lib/campaign-flow-limits";
import { PUBLISH_GRACE_DAYS } from "@/lib/creator/rules";
import { saveCampaignFlow } from "./flow-actions";

type NumKey = "publish_days" | "publish_grace_hours" | "bonus_day";

/** Admin → Parámetros: flujo de vídeos (borrador → publicación) y bonus (#291, #289, #178). */
export function CampaignFlowForm({ initial, version: initialVersion, readers }: { initial: CampaignFlowSettings; version: string | null; readers: { tiktok: boolean; others: boolean } }) {
  const [v, setV] = useState(initial);
  // Los números se editan como texto y se convierten al guardar: vaciar uno no envía 0.
  const [nums, setNums] = useState<Record<NumKey, string>>({ publish_days: String(initial.publish_days), publish_grace_hours: String(initial.publish_grace_hours), bonus_day: String(initial.bonus_day) });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [version, setVersion] = useState(initialVersion);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const set = (p: Partial<CampaignFlowSettings>) => setV((x) => ({ ...x, ...p }));
  const num = (k: NumKey, label: string, help: string) => (
    <div>
      <label className="label" htmlFor={`flow-${k}`}>{label}</label>
      <input id={`flow-${k}`} type="number" step="1" min={FLOW_LIMITS[k][0]} max={FLOW_LIMITS[k][1]} className="input" value={nums[k]} onChange={(e) => setNums((x) => ({ ...x, [k]: e.target.value }))} aria-invalid={errors[k] ? true : undefined} aria-describedby={errors[k] ? `flow-${k}-err` : undefined} />
      {errors[k] && <p id={`flow-${k}-err`} role="alert" className="mt-1 text-xs text-danger">{errors[k]}</p>}
      <p className="help">{help}</p>
    </div>
  );
  const toNumber = (x: string) => (x.trim() === "" ? null : Number(x.replace(",", ".")));
  return (
    <div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <label className="label" htmlFor="flow-pay_on">Cuándo se abona el vídeo al creador</label>
          <select id="flow-pay_on" className="input" value={v.pay_on} onChange={(e) => set({ pay_on: e.target.value === "publication" ? "publication" : "approval" })}>
            <option value="approval">Al aprobar el vídeo</option>
            <option value="publication">Al verificar la publicación</option>
          </select>
          <p className="help">Pendiente de decidir (flujo de campaña). Con «al verificar», el precio queda comprometido en la bolsa al aprobar y se carga al verificar el enlace. Solo afecta a los vídeos que se aprueben a partir del cambio.</p>
        </div>
        {num("publish_days", "Días para publicar tras la aprobación", `Plazo que ven el creador y el artista. Se avisa 24 h antes y al vencer. Pasados ${PUBLISH_GRACE_DAYS} días más sin publicar, si el vídeo no está pagado, la aprobación caduca sola.`)}
        {num("publish_grace_hours", "Margen al verificar la fecha (horas)", "Una publicación un poco tarde no se rechaza sola: pasa a revisión manual.")}
        {num("bonus_day", "Día del bonus por vídeo (campañas anteriores)", "Solo para los bonus por vídeo que siguen en juego en campañas anteriores a la bolsa de premios: días desde la publicación en que se decide cada bonus. Las campañas nuevas premian al top 3 con las views al terminar la campaña.")}
        <div>
          <label className="label">Verificación automática</label>
          <label className="mt-2 flex items-center gap-2 text-sm">
            <input type="checkbox" checked={v.auto_verify} onChange={(e) => set({ auto_verify: e.target.checked })} />
            Comprobar los enlaces automáticamente (TikTok con Chartex; Instagram y YouTube con Apify)
          </label>
          <p className="help">{readers.tiktok || readers.others ? "Comprueba que es público, de la cuenta vinculada, con el sound, los hashtags y las menciones y dentro del plazo. Lo que no se pueda comprobar pasa a revisión manual." : "No hay clave de Chartex ni APIFY_TOKEN: todos los enlaces se revisan a mano."}{readers.tiktok !== readers.others ? (readers.tiktok ? " Sin APIFY_TOKEN, los de Instagram y YouTube se revisan a mano." : " Sin la clave de Chartex, los de TikTok se revisan a mano.") : ""}</p>
        </div>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button
          type="button"
          className="btn-primary"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const r = await saveCampaignFlow({ ...v, publish_days: toNumber(nums.publish_days), publish_grace_hours: toNumber(nums.publish_grace_hours), bonus_day: toNumber(nums.bonus_day) }, version);
              setErrors(r.fieldErrors ?? {});
              if (r.ok && r.version !== undefined) setVersion(r.version);
              setMsg(r.ok ? { ok: true, text: "Guardado." } : { ok: false, text: r.error ?? "Error" });
            })
          }
        >
          {pending ? "Guardando…" : "Guardar flujo de vídeos"}
        </button>
        {msg && <p role={msg.ok ? "status" : "alert"} className={`text-sm ${msg.ok ? "text-ok" : "text-danger"}`}>{msg.text}</p>}
      </div>
    </div>
  );
}
