"use client";
import { useState, useTransition } from "react";
import type { CampaignFlowSettings } from "@/lib/campaign-settings";
import { FLOW_LIMITS } from "@/lib/campaign-flow-limits";
import { saveCampaignFlow } from "./flow-actions";

type NumKey = "publish_days" | "publish_grace_hours" | "bonus_day" | "counter_hours" | "extend_window_hours" | "extend_hours" | "review_hours";
const NUM_KEYS: NumKey[] = ["publish_days", "publish_grace_hours", "bonus_day", "counter_hours", "extend_window_hours", "extend_hours", "review_hours"];

/** Admin → Parámetros: flujo de vídeos (borrador → publicación) y bonus (#291, #289, #178). */
export function CampaignFlowForm({ initial, version: initialVersion, readers }: { initial: CampaignFlowSettings; version: string | null; readers: { tiktok: boolean; others: boolean } }) {
  const [v, setV] = useState(initial);
  // Los números se editan como texto y se convierten al guardar: vaciar uno no envía 0.
  const [nums, setNums] = useState<Record<NumKey, string>>(Object.fromEntries(NUM_KEYS.map((k) => [k, String(initial[k])])) as Record<NumKey, string>);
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
        <div className="sm:col-span-2">
          <p className="text-sm font-semibold">Plazos automáticos</p>
          <p className="help">Los revisa una tarea cada hora. No corren con la campaña o la organización en pausa, ni en las propuestas a macroinfluencers.</p>
        </div>
        {num("counter_hours", "Horas para responder a una contraoferta", "El creador la acepta o la rechaza en este tiempo; le avisamos cuando le quede 1 h. Si no responde, sale de la campaña.")}
        {num("extend_window_hours", "Horas del artista para darle más tiempo", "Cuando un creador no entrega a tiempo, el artista puede «Darle más tiempo» durante estas horas. Si no lo hace, el creador sale y se libera lo reservado.")}
        {num("extend_hours", "Tiempo extra (horas, una sola vez)", "Lo que se le da al pulsar «Darle más tiempo». Si vence también, el creador sale.")}
        {num("review_hours", "Horas para revisar un vídeo", "Un vídeo enviado que el artista no aprueba ni rechaza en este tiempo se aprueba solo. 0 = nunca. No se aplica cuando revisa Ritmya.")}
        {num("publish_days", "Días para publicar tras la aprobación (borradores)", "Solo para el flujo de borrador: plazo para publicar un borrador aprobado. Se avisa 24 h antes y al vencer.")}
        {num("publish_grace_hours", "Margen al verificar la fecha (horas)", "Una publicación un poco tarde no se rechaza sola: pasa a revisión manual.")}
        {num("bonus_day", "Día del bonus por vídeo (campañas anteriores)", "Solo para los bonus por vídeo que siguen en juego en campañas anteriores a la bolsa de premios: días desde la publicación en que se decide cada bonus. Las campañas nuevas premian al top 3 con las views al terminar la campaña.")}
        <div>
          <label className="label">Verificación automática</label>
          <label className="mt-2 flex items-center gap-2 text-sm">
            <input type="checkbox" checked={v.auto_verify} onChange={(e) => set({ auto_verify: e.target.checked })} />
            Comprobar los enlaces automáticamente (TikTok con Chartex; Instagram y YouTube con Apify)
          </label>
          <p className="help">{readers.tiktok || readers.others ? "Comprueba que es público, de la cuenta vinculada (por el id de la cuenta si lo tenemos) y con el formato de su propuesta (fotos o vídeo). Lo que el artista ya aprobó queda aprobado: las dudas te llegan como nota interna en la bandeja. Lo demás que no se pueda comprobar pasa a revisión manual." : "No hay clave de Chartex ni APIFY_TOKEN: todos los enlaces se revisan a mano."}{readers.tiktok !== readers.others ? (readers.tiktok ? " Sin APIFY_TOKEN, los de Instagram y YouTube se revisan a mano." : " Sin la clave de Chartex, los de TikTok se revisan a mano.") : ""}</p>
        </div>
        <div>
          <label className="label">Antes de cada cobro</label>
          <label className="mt-2 flex items-center gap-2 text-sm">
            <input type="checkbox" checked={v.payout_check_publications} onChange={(e) => set({ payout_check_publications: e.target.checked })} />
            Comprobar que los vídeos que se cobran siguen publicados
          </label>
          <p className="help">Al pedir un cobro se vuelven a leer sus vídeos. Lo de un vídeo borrado o archivado no se paga hasta que lo vuelva a publicar: «Esta campaña no la puedes cobrar porque has borrado o archivado el vídeo».</p>
        </div>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button
          type="button"
          className="btn-primary"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const r = await saveCampaignFlow({ ...v, ...Object.fromEntries(NUM_KEYS.map((k) => [k, toNumber(nums[k])])) }, version);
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
