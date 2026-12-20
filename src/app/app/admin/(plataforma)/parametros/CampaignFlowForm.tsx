"use client";
import { useState, useTransition } from "react";
import type { CampaignFlowSettings } from "@/lib/campaign-settings";
import { FLOW_LIMITS, PRIZE_RATIO_LIMITS, counterWarnText } from "@/lib/campaign-flow-limits";
import { saveCampaignFlow } from "./flow-actions";

type NumKey = "publish_days" | "publish_grace_hours" | "bonus_day" | "counter_hours" | "counter_warn_hours" | "extend_window_hours" | "extend_hours" | "review_hours" | "min_budget_eur" | "prize_settle_days" | "stats_refresh_days";
const NUM_KEYS: NumKey[] = ["publish_days", "publish_grace_hours", "bonus_day", "counter_hours", "counter_warn_hours", "extend_window_hours", "extend_hours", "review_hours", "min_budget_eur", "prize_settle_days", "stats_refresh_days"];

/** Admin → Parámetros: flujo de vídeos (borrador → publicación) y bonus (#291, #289, #178). */
export function CampaignFlowForm({ initial, version: initialVersion, readers }: { initial: CampaignFlowSettings; version: string | null; readers: { tiktok: boolean; others: boolean } }) {
  const [v, setV] = useState(initial);
  // Los números se editan como texto y se convierten al guardar: vaciar uno no envía 0.
  const [nums, setNums] = useState<Record<NumKey, string>>(Object.fromEntries(NUM_KEYS.map((k) => [k, String(initial[k])])) as Record<NumKey, string>);
  // El múltiplo del ranking admite decimales («1,1»): también como texto.
  const [ratio, setRatio] = useState(String(initial.prize_min_ratio).replace(".", ","));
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
          <p className="help">Por defecto, al aprobar el vídeo (lo que aprueba el artista se paga en ese momento). Con «al verificar», el precio queda comprometido en el presupuesto al aprobar y se carga al verificar el enlace. Solo afecta a los vídeos que se aprueben a partir del cambio.</p>
        </div>
        <div className="sm:col-span-2">
          <p className="text-sm font-semibold">Reglas de campaña y precio</p>
        </div>
        {num("min_budget_eur", "Presupuesto mínimo de una campaña (€)", "En lo que escribe el artista (con el servicio de Ritmya dentro). Se exige al crearla, al editarla y al publicarla. 0 = sin mínimo.")}
        <div>
          <label className="label" htmlFor="flow-prize_min_ratio">Mínimo para entrar en el ranking de premios (× la media)</label>
          <input id="flow-prize_min_ratio" type="text" inputMode="decimal" className="input" value={ratio} onChange={(e) => setRatio(e.target.value)} aria-invalid={errors.prize_min_ratio ? true : undefined} aria-describedby={errors.prize_min_ratio ? "flow-prize_min_ratio-err" : undefined} />
          {errors.prize_min_ratio && <p id="flow-prize_min_ratio-err" role="alert" className="mt-1 text-xs text-danger">{errors.prize_min_ratio}</p>}
          <p className="help">Solo puntúan los vídeos con al menos este múltiplo de la mediana de views del creador (1,1 = un 10 % más). Lo que no se adjudica vuelve a la organización. De {PRIZE_RATIO_LIMITS[0]} a {PRIZE_RATIO_LIMITS[1]}.</p>
        </div>
        {num("prize_settle_days", "Días tras el cierre para repartir los premios", "El ranking se cierra y se paga estos días después de terminar la campaña, con las views de cada vídeo en ese momento.")}
        {num("stats_refresh_days", "Días entre lecturas de las cifras del creador", "Las cifras de cada cuenta se vuelven a leer solas con esta frecuencia, y el creador solo puede pulsar «Actualizar cifras» una vez en este plazo.")}
        <div className="sm:col-span-2">
          <label className="label">Precio de las propuestas</label>
          <label className="mt-2 flex items-center gap-2 text-sm">
            <input type="checkbox" checked={v.block_below_range} onChange={(e) => set({ block_below_range: e.target.checked })} />
            No dejar bajar del mínimo del rango del creador
          </label>
          <p className="help">El rango se guarda al proponer. Con la casilla marcada, ni la propuesta, ni la contraoferta, ni la aceptación pueden quedar por debajo de su mínimo (sin ella, desde 1 €). Por encima de su máximo no se puede nunca.</p>
        </div>
        <div className="sm:col-span-2">
          <p className="text-sm font-semibold">Plazos automáticos</p>
          <p className="help">Los revisa una tarea cada hora. No corren con la campaña o la organización en pausa, ni en las propuestas a macroinfluencers.</p>
        </div>
        {num("counter_hours", "Horas para responder a una contraoferta", `El creador la acepta o la rechaza en este tiempo${counterWarnText(nums.counter_warn_hours)}. Si no responde, sale de la campaña.`)}
        {num("counter_warn_hours", "Aviso antes de que caduque una contraoferta (horas)", "Cuántas horas antes de que caduque una contraoferta avisamos al creador. 0 = sin aviso.")}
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
              const r = await saveCampaignFlow({ ...v, ...Object.fromEntries(NUM_KEYS.map((k) => [k, toNumber(nums[k])])), prize_min_ratio: toNumber(ratio) }, version);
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
