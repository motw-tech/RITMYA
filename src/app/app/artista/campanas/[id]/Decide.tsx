"use client";
import { useRef, useState, useTransition } from "react";
import { Icon } from "@/components/app/icons";
import { CAMPAIGN_LIMITS } from "@/lib/campaign-form";
import { canCancelCampaign, canPause, canResume } from "@/lib/campaign-rules";
import { formatMoney, formatNumber } from "@/lib/pricing";
import type { CampaignStatus } from "@/lib/database.types";
import { canFinishCampaign, FINISH_EFFECT_ORG } from "@/lib/campaign-transitions";
import { cancelBudgetRequestOrg, cancelCampaignOrg, decideCampaign, extendBudgetOrg, finishCampaignOrg, pauseCampaignOrg, type Result } from "../../actions";
import { READ_ONLY_HINT, ResultMsg, usePanel } from "../../PanelContext";

type Msg = { ok: boolean; text: string } | null;

function useAction() {
  const { flash } = usePanel();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<Msg>(null);
  const run = (fn: () => Promise<Result>, done?: () => void) =>
    start(async () => {
      const r = await fn();
      if (r.ok) {
        setMsg(null);
        flash({ ok: true, text: r.info ?? "Hecho." });
        done?.();
      } else setMsg({ ok: false, text: r.error ?? "Error" });
    });
  return { pending, msg, run };
}

/**
 * «Tu decisión sobre la campaña»: aprobar la que prepara Viralizamos (#46), comentarios que llegan a
 * Viralizamos (#150), pausar/reanudar (#145) y cancelar con motivo e impacto (#47).
 */
export function Decide({ campaignId, status, pausedBy, note, isOwner, hasBudget = false, pendingVideos, impact }: { campaignId: string; status: CampaignStatus; pausedBy: string | null; note: string; isOwner: boolean; hasBudget?: boolean; pendingVideos: number; impact: { proposals: number; creators: number } }) {
  const { readOnly } = usePanel();
  const [text, setText] = useState(note);
  const [arm, setArm] = useState<"cancel" | "finish" | null>(null);
  const [reason, setReason] = useState("");
  const { pending, msg, run } = useAction();
  const closed = status === "finished" || status === "cancelled";
  const pauseNo = canPause(status);
  const resumeNo = canResume(status, pausedBy);
  const cancelNo = canCancelCampaign(status, pendingVideos);
  const finishNo = canFinishCampaign(status);
  if (readOnly) {
    return (
      <div className="space-y-2 text-sm">
        <p className="whitespace-pre-wrap text-white/75">{note || "Sin comentarios para Viralizamos."}</p>
        <p className="text-xs text-white/60">{READ_ONLY_HINT}: no se puede cambiar nada.</p>
      </div>
    );
  }
  return (
    <div className="space-y-3">
      <div>
        <label className="label" htmlFor="org-note">Detalles o comentarios para Viralizamos</label>
        <textarea id="org-note" className="input min-h-24" value={text} maxLength={CAMPAIGN_LIMITS.note} onChange={(e) => setText(e.target.value)} placeholder="Ej.: usar el estribillo a partir del segundo 32, evitar vídeos de humor negro, etiquetar @artista…" disabled={closed} aria-describedby="org-note-help" />
        <p id="org-note-help" className="help">{formatNumber(text.length)} / {formatNumber(CAMPAIGN_LIMITS.note)} · Al guardar, se lo enviamos a Viralizamos.</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {status === "pending_approval" && hasBudget && !isOwner && <p className="text-xs text-white/60">Esta campaña tiene bolsa y aprobarla reserva saldo: la aprueba el responsable de la organización.</p>}
        {status === "pending_approval" && (hasBudget ? isOwner : true) && (
          <button type="button" className="btn-primary min-h-11" disabled={pending} aria-busy={pending} onClick={() => run(() => decideCampaign({ campaign_id: campaignId, decision: "approve", note: text }))}>
            <Icon name="check" size={16} /> {pending ? "Aprobando…" : "Aprobar campaña"}
          </button>
        )}
        {!closed && (
          <button type="button" className="btn-secondary min-h-11 text-sm" disabled={pending || text.trim() === note.trim()} onClick={() => run(() => decideCampaign({ campaign_id: campaignId, decision: "note", note: text }))}>Guardar comentario</button>
        )}
        {!pauseNo && (
          <button type="button" className="btn-ghost min-h-11 text-sm" disabled={pending} onClick={() => run(() => pauseCampaignOrg({ campaign_id: campaignId, pause: true }))}><Icon name="clock" size={14} /> Pausar</button>
        )}
        {status === "paused" && (
          resumeNo ? <p className="text-xs text-white/60">{resumeNo}</p> : <button type="button" className="btn-secondary min-h-11 text-sm" disabled={pending} onClick={() => run(() => pauseCampaignOrg({ campaign_id: campaignId, pause: false }))}>Reanudar</button>
        )}
        {!finishNo && isOwner && !arm && <button type="button" className="btn-ghost min-h-11 text-sm" disabled={pending} onClick={() => setArm("finish")}>Terminar campaña</button>}
        {!closed && isOwner && !arm && <button type="button" className="btn-ghost min-h-11 text-sm text-danger" disabled={pending} onClick={() => setArm("cancel")}>Cancelar campaña</button>}
      </div>
      {!pauseNo && <p className="text-xs text-white/60">En pausa no entran creadores, no se suben vídeos ni se aprueban. Avisamos a los creadores dentro.</p>}
      {arm === "finish" && (
        <div role="group" aria-label="Confirmación" className="space-y-2 rounded-xl border border-white/15 bg-white/[.04] p-3 text-xs" onKeyDown={(e) => e.key === "Escape" && setArm(null)}>
          <p className="text-white/80">¿Terminar la campaña ahora, antes de su fecha de fin? {FINISH_EFFECT_ORG}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-secondary min-h-11 text-xs" disabled={pending} aria-busy={pending} autoFocus onClick={() => run(() => finishCampaignOrg({ campaign_id: campaignId }), () => setArm(null))}>{pending ? "Terminando…" : "Sí, terminar la campaña"}</button>
            <button type="button" className="btn-ghost min-h-11 text-xs" onClick={() => setArm(null)}>No</button>
          </div>
        </div>
      )}
      {arm === "cancel" && (
        <form className="space-y-2 rounded-xl border border-danger/40 bg-danger/10 p-3 text-xs" onSubmit={(e) => { e.preventDefault(); run(() => cancelCampaignOrg({ campaign_id: campaignId, reason }), () => setArm(null)); }} onKeyDown={(e) => e.key === "Escape" && setArm(null)}>
          {cancelNo ? (
            <p role="alert" className="text-warn">{cancelNo}</p>
          ) : (
            <>
              <p className="text-white/80">
                Al cancelar se cierran <strong className="text-white">{impact.proposals}</strong> propuesta{impact.proposals === 1 ? "" : "s"} abierta{impact.proposals === 1 ? "" : "s"} y salen <strong className="text-white">{impact.creators}</strong> creador{impact.creators === 1 ? "" : "es"} que están dentro; cada uno recibe un email con el motivo. Los vídeos ya aprobados se mantienen y se pagan lo acordado. No se puede deshacer.
              </p>
              <label htmlFor="cancel-reason" className="label">Motivo (lo verán los creadores)</label>
              <textarea id="cancel-reason" className="input min-h-16" value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} autoFocus />
            </>
          )}
          <div className="flex flex-wrap gap-2">
            {!cancelNo && <button className="btn-secondary min-h-11 text-xs text-danger" disabled={pending || reason.trim().length < 5} aria-busy={pending}>{pending ? "Cancelando…" : "Sí, cancelar la campaña"}</button>}
            <button type="button" className="btn-ghost min-h-11 text-xs" onClick={() => setArm(null)}>No</button>
          </div>
        </form>
      )}
      <ResultMsg msg={msg} />
    </div>
  );
}

/** «Ampliar bolsa» (#48): con saldo libre (más el crédito permitido) se aplica al momento; si no, queda pendiente del próximo ingreso. */
export function ExtendBudget({ campaignId, freeOrgCents, creditCents = 0, pendingRequest }: { campaignId: string; freeOrgCents: number; creditCents?: number; pendingRequest: { id: string; amount_cents: number; created_at: string } | null }) {
  const { readOnly } = usePanel();
  const [open, setOpen] = useState(false);
  const [eur, setEur] = useState("");
  const { pending, msg, run } = useAction();
  // Mismo request_id en cada envío de esta ampliación (doble clic, reintento) hasta que se guarda: no se amplía dos veces.
  const requestId = useRef<string | null>(null);
  if (readOnly) return null;
  if (pendingRequest) {
    return (
      <div id="ampliar-bolsa" className="flex flex-wrap items-center gap-2 text-xs">
        <span className="rounded-full bg-warn/15 px-2.5 py-1 font-semibold text-warn">Ampliación de {formatMoney(pendingRequest.amount_cents)} pendiente de ingreso</span>
        <button type="button" className="btn-ghost min-h-11 text-xs" disabled={pending} onClick={() => run(() => cancelBudgetRequestOrg(pendingRequest.id))}>Anular</button>
        <ResultMsg msg={msg} />
      </div>
    );
  }
  const cents = eur === "" ? 0 : Math.round(Number(eur)) * 100;
  const room = freeOrgCents + creditCents;
  if (!open) return <button id="ampliar-bolsa" type="button" className="btn-secondary min-h-11 text-xs" onClick={() => setOpen(true)}><Icon name="money" size={14} /> Ampliar bolsa</button>;
  return (
    <form id="ampliar-bolsa" className="flex flex-wrap items-center gap-2 text-xs" onSubmit={(e) => { e.preventDefault(); if (cents) { requestId.current ??= globalThis.crypto?.randomUUID?.() ?? null; const rid = requestId.current ?? undefined; run(() => extendBudgetOrg({ campaign_id: campaignId, amount_eur: cents / 100, request_id: rid }), () => { requestId.current = null; setEur(""); setOpen(false); }); } }} onKeyDown={(e) => e.key === "Escape" && setOpen(false)}>
      <label htmlFor="extend-eur" className="sr-only">Euros que añadir a la bolsa</label>
      <input id="extend-eur" type="number" min={1} step={1} inputMode="numeric" className="input max-w-32" value={eur} onChange={(e) => setEur(e.target.value)} placeholder="€" autoFocus aria-describedby="extend-help" />
      <button className="btn-primary min-h-11 text-xs" disabled={pending || !cents} aria-busy={pending}>{pending ? "Guardando…" : cents && cents > room ? "Pedir ampliación" : "Ampliar"}</button>
      <button type="button" className="btn-ghost min-h-11 text-xs" onClick={() => setOpen(false)}>Cancelar</button>
      <p id="extend-help" className="w-full text-white/60">
        {/* Margen real (saldo libre + crédito): con el saldo libre en negativo, el crédito ya está en parte usado. */}
        Puedes ampliar al momento hasta {formatMoney(Math.max(room, 0))}{creditCents > 0 ? ` (saldo libre de la organización más ${formatMoney(creditCents)} de crédito permitido)` : " (saldo libre de la organización)"}.{cents > room ? " No llega: la ampliación quedará pendiente y se aplicará sola cuando registremos tu ingreso." : cents ? " Se aplica al momento." : ""}
      </p>
      <ResultMsg msg={msg} className="w-full" />
    </form>
  );
}
