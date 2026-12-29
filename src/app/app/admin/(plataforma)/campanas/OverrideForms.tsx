"use client";
/**
 * Botones de las salidas de Ritmya (override-actions.ts): cada uno se abre, pide el motivo (queda en Actividad) y
 * enseña el resultado. Ningún flujo queda bloqueado para el admin (21/12/2026).
 */
import { useState, useTransition, type ReactNode } from "react";
import { decideCollabStepAdmin, offerVideosAdmin, readmitCreatorAdmin, reopenVideoAdmin, reverseVideoAdmin, setCampaignEndAdmin, setCollabStageAdmin, type OverrideResult } from "./override-actions";

function useRun() {
  const [pending, start] = useTransition();
  const [res, setRes] = useState<OverrideResult | null>(null);
  const run = (fn: () => Promise<OverrideResult>) => start(async () => setRes(await fn()));
  return { pending, res, run };
}

function Msg({ res }: { res: OverrideResult | null }) {
  if (!res) return null;
  return <p role="status" className={`w-full text-xs ${res.ok ? "text-ok" : "text-danger"}`}>{res.ok ? res.info ?? "Hecho." : res.error}</p>;
}

/** Botón que abre un pequeño formulario con el motivo y los campos de cada salida. */
function Override({ label, tone = "", title, children, onSubmit, submitLabel, danger }: { label: string; tone?: string; title: string; children?: ReactNode; onSubmit: (reason: string) => Promise<OverrideResult>; submitLabel: string; danger?: boolean }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const { pending, res, run } = useRun();
  if (res?.ok) return <Msg res={res} />;
  if (!open) return <button type="button" className={`btn-ghost px-2 text-xs ${tone}`} onClick={() => setOpen(true)}>{label}</button>;
  return (
    <form
      className="flex w-full flex-wrap items-end gap-2 rounded-lg border border-border bg-background p-2"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => onSubmit(reason));
      }}
    >
      <p className="w-full text-xs font-semibold">{title}</p>
      {children}
      <div className="min-w-48 flex-1">
        <label className="label text-xs">
          Motivo (queda en Actividad)
          <input className="input text-xs" value={reason} onChange={(e) => setReason(e.target.value)} required minLength={3} maxLength={500} />
        </label>
      </div>
      <button className={`btn-secondary px-3 text-xs ${danger ? "text-danger" : ""}`} disabled={pending}>{pending ? "…" : submitLabel}</button>
      <button type="button" className="btn-ghost px-2 text-xs" onClick={() => setOpen(false)}>Cerrar</button>
      <Msg res={res} />
    </form>
  );
}

/** 1, 2, 8. Meter (o volver a meter) a un creador, aunque esté de baja, rechazado o la campaña esté llena o terminada. */
export function ReadmitCreatorAdmin({ applicationId, campaignId, defaultEur }: { applicationId: string; campaignId: string; defaultEur: number | null }) {
  const [eur, setEur] = useState(defaultEur != null ? String(defaultEur) : "");
  return (
    <Override
      label="Meter en la campaña"
      tone="text-brand"
      title="Meter en la campaña (sin fecha de fin, máximo de creadores, pausa ni su rango)"
      submitLabel="Meter"
      onSubmit={(reason) => readmitCreatorAdmin({ application_id: applicationId, campaign_id: campaignId, price_eur: eur.trim() ? Number(eur.replace(",", ".")) : null, reason })}
    >
      <div>
        <label className="label text-xs">
          Precio por vídeo para el artista (€)
          <input className="input w-28 text-xs" inputMode="decimal" value={eur} onChange={(e) => setEur(e.target.value)} />
        </label>
      </div>
    </Override>
  );
}

/** Ofrecer otro vídeo (o un pack) a quien ya está dentro: cuántos, precio, formato y días. */
export function OfferVideosAdmin({ applicationId, campaignId, defaultEur, format, formats, days: defaultDays }: { applicationId: string; campaignId: string; defaultEur: number | null; format: string | null; formats: { value: string; label: string }[]; days: number }) {
  const [count, setCount] = useState("1");
  const [eur, setEur] = useState(defaultEur != null ? String(defaultEur) : "");
  const [fmt, setFmt] = useState(format ?? formats[0]?.value ?? "");
  const [days, setDays] = useState(String(defaultDays));
  const num = (v: string) => (v.trim() ? Number(v.replace(",", ".")) : NaN);
  return (
    <Override
      label="Ofrecer otro vídeo"
      tone="text-brand"
      title="Ofrecerle más vídeos en esta campaña (los que ya entregó no cambian)"
      submitLabel="Ofrecer"
      onSubmit={(reason) => offerVideosAdmin({ application_id: applicationId, campaign_id: campaignId, count: num(count), price_eur: num(eur), format: fmt || null, days: num(days), reason })}
    >
      <div>
        <label className="label text-xs">
          Vídeos nuevos
          <input type="number" className="input w-20 text-xs" min={1} max={10} value={count} onChange={(e) => setCount(e.target.value)} required />
        </label>
      </div>
      <div>
        <label className="label text-xs">
          Precio por vídeo para el artista (€)
          <input className="input w-28 text-xs" inputMode="decimal" value={eur} onChange={(e) => setEur(e.target.value)} required />
        </label>
      </div>
      {formats.length > 0 && (
        <div>
          <label className="label text-xs">
            Formato
            <select className="input text-xs" value={fmt} onChange={(e) => setFmt(e.target.value)}>
              {formats.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
            </select>
          </label>
        </div>
      )}
      <div>
        <label className="label text-xs">
          Días para entregar
          <input type="number" className="input w-20 text-xs" min={1} max={90} value={days} onChange={(e) => setDays(e.target.value)} required />
        </label>
      </div>
    </Override>
  );
}

/** 3, 7. Fecha de fin nueva (sin el tope de un mes); si está terminada o cancelada, la reabre. */
export function CampaignEndAdmin({ campaignId, closed, endDate, today }: { campaignId: string; closed: boolean; endDate: string | null; today: string }) {
  const [end, setEnd] = useState(endDate && endDate >= today ? endDate : today);
  return (
    <Override
      label={closed ? "Reabrir la campaña" : "Cambiar la fecha de fin"}
      tone={closed ? "text-brand" : ""}
      title={closed ? "Reabrir la campaña hasta una fecha nueva" : "Fecha de fin (sin el tope de un mes)"}
      submitLabel={closed ? "Reabrir" : "Guardar"}
      onSubmit={(reason) => setCampaignEndAdmin({ campaign_id: campaignId, end_date: end, reason })}
    >
      <div>
        <label className="label text-xs">
          Termina el
          <input type="date" className="input text-xs" min={today} value={end} onChange={(e) => setEnd(e.target.value)} required />
        </label>
      </div>
    </Override>
  );
}

/** 4. Anular una aprobación sin límite de tiempo. */
export function ReverseVideoAdmin({ videoId, campaignId, priceLabel }: { videoId: string; campaignId: string; priceLabel?: string }) {
  return (
    <Override
      label="Anular la aprobación"
      tone="text-danger"
      danger
      title={`Anular la aprobación${priceLabel ? ` (${priceLabel})` : ""}: vuelve el cargo a la organización; si el creador ya lo pidió o cobró, se lo queda y lo asume Ritmya`}
      submitLabel="Anular"
      onSubmit={(reason) => reverseVideoAdmin({ video_id: videoId, campaign_id: campaignId, reason })}
    />
  );
}

/** 5. Un vídeo rechazado o anulado vuelve a «en revisión». */
export function ReopenVideoAdmin({ videoId, campaignId }: { videoId: string; campaignId: string }) {
  return (
    <Override
      label="Volver a revisión"
      tone="text-brand"
      title="El vídeo vuelve a «en revisión»: después lo apruebas, pides cambios o lo rechazas"
      submitLabel="Volver a revisión"
      onSubmit={(reason) => reopenVideoAdmin({ video_id: videoId, campaign_id: campaignId, reason })}
    />
  );
}

const STAGES = [
  { value: "script", label: "Guion" },
  { value: "draft", label: "Borrador" },
  { value: "publish", label: "Publicar" },
];

/** 9. Paso en curso de una colaboración y su plazo (cuantas veces haga falta). */
export function CollabStageAdmin({ applicationId, campaignId, stage, dueLocal }: { applicationId: string; campaignId: string; stage: string | null; dueLocal: string }) {
  const [st, setSt] = useState(stage ?? "draft");
  const [due, setDue] = useState(dueLocal);
  return (
    <Override
      label="Paso y plazo de la colaboración"
      title="Paso en curso y plazo (hora de Madrid)"
      submitLabel="Guardar"
      onSubmit={(reason) => setCollabStageAdmin({ application_id: applicationId, campaign_id: campaignId, stage: st, due, reason })}
    >
      <div>
        <label className="label text-xs">
          Paso
          <select className="input text-xs" value={st} onChange={(e) => setSt(e.target.value)}>
            {STAGES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </select>
        </label>
      </div>
      <div>
        <label className="label text-xs">
          Plazo
          <input type="datetime-local" className="input text-xs" value={due} onChange={(e) => setDue(e.target.value)} required />
        </label>
      </div>
    </Override>
  );
}

/** 9. Guion o borrador enviado: Ritmya lo aprueba o pide cambios. */
export function CollabStepAdmin({ stepId, campaignId }: { stepId: string; campaignId: string }) {
  const [comment, setComment] = useState("");
  const { pending, res, run } = useRun();
  if (res?.ok) return <Msg res={res} />;
  return (
    <div className="flex w-full flex-wrap items-center gap-2">
      <label className="sr-only" htmlFor={`cs-${stepId}`}>Comentario para el creador</label>
      <input id={`cs-${stepId}`} className="input max-w-64 text-xs" placeholder="Comentario (obligatorio para pedir cambios)" value={comment} onChange={(e) => setComment(e.target.value)} maxLength={2000} />
      <button type="button" className="btn-primary px-3 text-xs" disabled={pending} onClick={() => run(() => decideCollabStepAdmin({ step_id: stepId, campaign_id: campaignId, approve: true, comment }))}>Aprobar</button>
      <button type="button" className="btn-secondary px-3 text-xs" disabled={pending} onClick={() => run(() => decideCollabStepAdmin({ step_id: stepId, campaign_id: campaignId, approve: false, comment }))}>Pedir cambios</button>
      <Msg res={res} />
    </div>
  );
}
