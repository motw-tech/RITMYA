"use client";
import { useId, useState, useTransition } from "react";
import { Icon } from "@/components/app/icons";
import { COLLAB_STAGES, hoursLeftText, pieceLabel, STAGE_LABEL, STAGE_NOUN, type CollabStage, type CollabType, type StageClock } from "@/lib/collab";
import { formatDateTimeEs } from "@/lib/dates";
import { cancelCollabOrg, decideCollabStepOrg, extendCollabOrg, type CollabResult } from "./collab-actions";

export type CollabReviewStep = { id: string; kind: "script" | "draft"; body: string | null; status: "submitted" | "approved" | "changes"; org_comment: string | null; created_at: string; hasFile: boolean; piece: number };

/**
 * Bloque 6b: el artista sigue los pasos de una colaboración directa. Aprueba el guion o el borrador (o pide cambios) y,
 * si el creador se pasa del plazo, le da 24 h más (una vez por paso) o la cancela: lo aprobado se mantiene y lo que no
 * entregó vuelve al saldo libre. Con varios vídeos, cada uno con su guion y su borrador (pregunta 9 de Codex).
 */
export function CollabReview({ campaignId, applicationId, creatorName, type, stage, clock, steps, canDecide, canCancel, piece = 1, total = 1 }: { campaignId: string; applicationId: string; creatorName: string; type: CollabType; stage: CollabStage; clock: StageClock; steps: CollabReviewStep[]; canDecide: boolean; canCancel: boolean; piece?: number; total?: number }) {
  const order = COLLAB_STAGES[type];
  const label = pieceLabel(piece, total);
  const at = order.indexOf(stage);
  const pending = steps.find((s) => s.status === "submitted") ?? null;
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, start] = useTransition();
  const run = (fn: () => Promise<CollabResult>) =>
    start(async () => {
      setMsg(null);
      const r = await fn();
      setMsg({ ok: r.ok, text: r.ok ? (r.info ?? "Hecho.") : (r.error ?? "No se ha podido completar.") });
    });

  return (
    <section className="vz-app-card px-4 py-4" aria-labelledby="pasos-colab">
      <h2 id="pasos-colab" className="text-lg font-extrabold">Pasos con {creatorName}{label ? <span className="ml-2 text-sm font-semibold text-muted">· {label}</span> : null}</h2>
      <ol className="mt-3 flex flex-wrap gap-2 text-sm">
        {order.map((st, i) => (
          <li key={st} className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 ${i < at ? "border-ok/40 text-ok" : i === at ? "border-brand bg-brand/10 font-semibold" : "border-border text-muted"}`} aria-current={i === at ? "step" : undefined}>
            {i < at ? <Icon name="check" size={14} /> : <span aria-hidden="true">{i + 1}.</span>} {STAGE_LABEL[st]}
          </li>
        ))}
      </ol>
      <p className="mt-3 text-sm text-muted">
        {pending ? `Te toca revisar ${STAGE_NOUN[pending.kind]}. Mientras lo revisas no corre su plazo.`
          : clock.kind === "running" ? `${hoursLeftText(clock.hoursLeft)} para que envíe ${STAGE_NOUN[stage]} (hasta el ${formatDateTimeEs(clock.dueAt)}).`
          : clock.kind === "expired" ? null
          : clock.kind === "paused" ? "Campaña en pausa: el plazo está congelado. Al reanudarla, el creador tendrá el tiempo que le quedaba."
          : stage === "publish" ? "Ha publicado: revisa el vídeo en «Vídeos»." : null}
      </p>

      {clock.kind === "expired" && !pending && (
        <div className="mt-3 space-y-2 rounded-lg border border-danger/40 bg-danger/10 p-3 text-sm">
          <p><strong>{creatorName} no ha enviado {STAGE_NOUN[stage]} a tiempo.</strong> {clock.extended ? "Ya le diste 24 h más en este paso." : "Puedes darle 24 h más (una sola vez) o cancelar."} Al cancelar, lo que ya aprobaste se mantiene y lo que no entregó vuelve a tu saldo libre.{clock.cancelAt ? ` Si no decides, se cancela sola el ${formatDateTimeEs(clock.cancelAt)}.` : ""}</p>
          <div className="flex flex-wrap gap-2">
            {!clock.extended && canDecide && <button type="button" className="btn-secondary text-xs" disabled={busy} onClick={() => run(() => extendCollabOrg({ application_id: applicationId }))}>Darle 24 h más</button>}
            {canCancel && <button type="button" className="btn-ghost text-xs text-danger" disabled={busy} onClick={() => { if (confirm("¿Cancelar la colaboración? Lo ya aprobado se mantiene y lo que no entregó vuelve a tu saldo libre.")) run(() => cancelCollabOrg({ campaign_id: campaignId })); }}>Cancelar la colaboración</button>}
          </div>
          {!canCancel && <p className="text-xs text-muted">Cancelar lo puede hacer el responsable de tu equipo.</p>}
        </div>
      )}

      {pending && <PendingStep step={pending} canDecide={canDecide} busy={busy} run={run} />}
      {msg && <p className={`mt-2 text-sm ${msg.ok ? "text-ok" : "text-danger"}`} role={msg.ok ? "status" : "alert"}>{msg.text}</p>}

      {steps.some((s) => s.status !== "submitted") && (
        <ul className="mt-4 space-y-2 border-t border-border pt-3">
          {steps.filter((s) => s.status !== "submitted").map((s) => (
            <li key={s.id} className="text-sm">
              <p className="flex flex-wrap items-center gap-2">
                <span className="font-semibold">{STAGE_LABEL[s.kind]}{total > 1 ? ` · vídeo ${s.piece}` : ""}</span>
                <span className="text-xs text-muted">{formatDateTimeEs(s.created_at)}</span>
                <span className={`vz-app-tag ${s.status === "approved" ? "text-ok" : "text-warn"}`}>{s.status === "approved" ? "Aprobado" : "Cambios pedidos"}</span>
                {s.hasFile && <a className="text-xs text-brand underline" href={`/app/artista/archivo?paso=${s.id}`} target="_blank" rel="noreferrer">Ver vídeo</a>}
              </p>
              {s.kind === "script" && s.body && <p className="mt-1 line-clamp-3 whitespace-pre-line text-foreground/80">{s.body}</p>}
              {s.org_comment && <p className="mt-1 text-xs text-muted">Tu comentario: {s.org_comment}</p>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function PendingStep({ step, canDecide, busy, run }: { step: CollabReviewStep; canDecide: boolean; busy: boolean; run: (fn: () => Promise<CollabResult>) => void }) {
  const id = useId();
  const [comment, setComment] = useState("");
  return (
    <div className="mt-3 space-y-3 rounded-xl border border-brand/40 bg-background p-4 text-sm">
      <p className="font-semibold">{step.kind === "script" ? "Guion para revisar" : "Borrador para revisar"}{step.piece > 1 ? ` · vídeo ${step.piece}` : ""} <span className="text-xs font-normal text-muted">· {formatDateTimeEs(step.created_at)}</span></p>
      {step.kind === "script" && step.body && <p className="whitespace-pre-line rounded-lg bg-foreground/5 p-3">{step.body}</p>}
      {step.kind === "draft" && (
        <>
          {step.hasFile && <a className="btn-secondary inline-flex text-xs" href={`/app/artista/archivo?paso=${step.id}`} target="_blank" rel="noreferrer"><Icon name="play" size={14} /> Ver el borrador</a>}
          {step.body && <p className="text-foreground/80">Nota del creador: {step.body}</p>}
        </>
      )}
      {canDecide ? (
        <>
          <div>
            <label className="label" htmlFor={`${id}-c`}>Comentario (obligatorio si pides cambios)</label>
            <textarea id={`${id}-c`} className="input min-h-20" maxLength={2000} value={comment} onChange={(e) => setComment(e.target.value)} />
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-primary text-xs" disabled={busy} onClick={() => run(() => decideCollabStepOrg({ step_id: step.id, approve: true, comment }))}>{step.kind === "script" ? "Aprobar guion" : "Aprobar borrador"}</button>
            <button type="button" className="btn-secondary text-xs" disabled={busy || comment.trim().length < 3} onClick={() => run(() => decideCollabStepOrg({ step_id: step.id, approve: false, comment }))}>Pedir cambios</button>
          </div>
        </>
      ) : (
        <p className="text-xs text-muted">Lo revisa quien tiene permiso para revisar vídeos en tu equipo.</p>
      )}
    </div>
  );
}
