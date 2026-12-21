"use client";
import { useId, useRef, useState, useTransition } from "react";
import { FormMessage } from "@/components/app/creator/FormMessage";
import { FileField, UploadProgress } from "@/components/app/creator/FileField";
import { useUpload } from "@/components/app/creator/useUpload";
import { Icon } from "@/components/app/icons";
import type { Msg } from "@/lib/creator/result";
import { COLLAB_STAGES, hoursLeftText, pieceLabel, STAGE_LABEL, STAGE_NOUN, type CollabStage, type CollabType, type StageClock } from "@/lib/collab";
import { formatDateTimeEs } from "@/lib/dates";
import { submitCollabStep } from "./collab-actions";

export type CollabStepView = { id: string; kind: "script" | "draft"; body: string | null; status: "submitted" | "approved" | "changes"; org_comment: string | null; created_at: string; piece: number };

/**
 * Bloque 6b: pasos de una colaboración directa en el panel del creador. Arriba, los pasos (hecho / ahora / después) y
 * el plazo; debajo, lo que toca enviar (guion o borrador) y lo que ya ha enviado con la respuesta del artista. El paso
 * «Publicar» es el envío del enlace de siempre (Tus vídeos). Con varios vídeos, cada uno pasa por sus pasos (pregunta 9
 * de Codex): «Vídeo 2 de 3».
 */
export function CollabSteps({ campaignId, userId, type, stage, clock, steps, canSend, piece = 1, total = 1 }: { campaignId: string; userId: string; type: CollabType; stage: CollabStage; clock: StageClock; steps: CollabStepView[]; canSend: boolean; piece?: number; total?: number }) {
  const order = COLLAB_STAGES[type];
  const at = order.indexOf(stage);
  const pending = steps.some((s) => s.status === "submitted");
  const lastChanges = steps.find((s) => s.piece === piece && s.kind === stage && s.status === "changes");
  const label = pieceLabel(piece, total);
  return (
    <section className="vz-app-card px-4 py-4" aria-labelledby="pasos">
      <h2 id="pasos" className="text-lg font-extrabold">Pasos de la colaboración{label ? <span className="ml-2 text-sm font-semibold text-muted">· {label}</span> : null}</h2>
      {label && <p className="mt-1 text-xs text-muted">Cada vídeo tiene su guion y su borrador: cuando publiques este, empieza el siguiente.</p>}
      <ol className="mt-3 flex flex-wrap gap-2 text-sm">
        {order.map((st, i) => (
          <li key={st} className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 ${i < at ? "border-ok/40 text-ok" : i === at ? "border-brand bg-brand/10 font-semibold" : "border-border text-muted"}`} aria-current={i === at ? "step" : undefined}>
            {i < at ? <Icon name="check" size={14} /> : <span aria-hidden="true">{i + 1}.</span>} {STAGE_LABEL[st]}
          </li>
        ))}
      </ol>
      <ClockLine clock={clock} stage={stage} pending={pending} />
      {lastChanges && !pending && (
        <p className="mt-3 rounded-lg border border-warn/40 bg-warn/10 px-3 py-2 text-sm">
          <strong>El artista pide cambios:</strong> {lastChanges.org_comment}
        </p>
      )}
      {stage !== "publish" && canSend && !pending && <StepForm campaignId={campaignId} userId={userId} kind={stage} />}
      {stage === "publish" && <p className="mt-3 text-sm text-muted">Publica el vídeo en tu cuenta como lo aprobó el artista y pega el enlace en «Tus vídeos».</p>}
      {steps.length > 0 && (
        <ul className="mt-4 space-y-2 border-t border-border pt-3">
          {steps.map((s) => (
            <li key={s.id} className="text-sm">
              <p className="flex flex-wrap items-center gap-2">
                <span className="font-semibold">{STAGE_LABEL[s.kind]}{total > 1 ? ` · vídeo ${s.piece}` : ""}</span>
                <span className="text-xs text-muted">{formatDateTimeEs(s.created_at)}</span>
                <span className={`vz-app-tag ${s.status === "approved" ? "text-ok" : s.status === "changes" ? "text-warn" : ""}`}>{s.status === "approved" ? "Aprobado" : s.status === "changes" ? "Cambios pedidos" : "En revisión"}</span>
              </p>
              {s.kind === "script" && s.body && <p className="mt-1 whitespace-pre-line text-foreground/80">{s.body}</p>}
              {s.kind === "draft" && s.body && <p className="mt-1 text-foreground/80">{s.body}</p>}
              {s.status === "changes" && s.org_comment && <p className="mt-1 text-xs text-muted">Comentario: {s.org_comment}</p>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function ClockLine({ clock, stage, pending }: { clock: StageClock; stage: CollabStage; pending: boolean }) {
  if (stage === "publish" && !pending && clock.kind === "reviewing") return <p className="mt-3 text-sm text-muted">Has enviado el enlace: el artista revisa tu vídeo publicado.</p>;
  if (clock.kind === "paused") return <p className="mt-3 text-sm text-muted">El artista ha pausado la campaña: tu plazo está congelado. Cuando la reanude, tendrás el tiempo que te quedaba.</p>;
  if (pending || clock.kind === "reviewing") return <p className="mt-3 text-sm text-muted">El artista está revisando {STAGE_NOUN[stage === "publish" ? "draft" : stage]}. Mientras tanto no corre tu plazo.</p>;
  if (clock.kind === "running") {
    return (
      <p className={`mt-3 text-sm ${clock.soon ? "font-semibold text-warn" : "text-muted"}`}>
        {hoursLeftText(clock.hoursLeft)} para enviar {STAGE_NOUN[stage]} (hasta el {formatDateTimeEs(clock.dueAt)}).
      </p>
    );
  }
  if (clock.kind === "expired") {
    return <p className="mt-3 text-sm font-semibold text-danger">Se ha pasado el plazo. Envíalo cuanto antes: el artista puede darte 24 h más o cancelar la colaboración, y si no responde en 24 h se cancela sola (lo que ya te aprobó se mantiene).</p>;
  }
  return null;
}

function StepForm({ campaignId, userId, kind }: { campaignId: string; userId: string; kind: "script" | "draft" }) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [text, setText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const { upload, cancel, state, percent, error } = useUpload("privado");

  const send = () =>
    start(async () => {
      setMsg(null);
      let filePath: string | undefined;
      if (kind === "draft") {
        if (!file) return;
        const up = await upload(file, `${userId}/videos`, { maxMb: 200, accept: /^video\/(mp4|quicktime|webm)$/, acceptText: "Sube un vídeo mp4, mov o webm." });
        if (!up) return;
        filePath = up.path;
      }
      const r = await submitCollabStep({ campaign_id: campaignId, kind, body: text, file_path: filePath });
      if (!r.ok) return setMsg({ ok: false, text: r.error ?? "No se ha podido enviar." });
      setText("");
      setFile(null);
      if (input.current) input.current.value = "";
      setMsg({ ok: true, text: "Enviado. Te avisamos en cuanto el artista lo revise." });
    });

  return (
    <div className="mt-4 space-y-3 rounded-xl border border-border bg-background p-4 text-sm">
      {kind === "script" ? (
        <div>
          <label className="label" htmlFor={`${id}-script`}>Tu guion</label>
          <textarea id={`${id}-script`} className="input min-h-32" maxLength={5000} value={text} onChange={(e) => setText(e.target.value)} placeholder="Qué vas a decir y mostrar, en orden: cómo empiezas, cómo presentas la canción y cómo terminas." />
          <p className="help">El artista lo aprueba o te pide cambios antes de que grabes el borrador.</p>
        </div>
      ) : (
        <>
          <FileField label="Vídeo del borrador" placeholder="Elige el vídeo sin publicar (mp4, mov o webm, máx. 200 MB)" accept="video/mp4,video/quicktime,video/webm" file={file} onFile={setFile} inputRef={input} disabled={pending} />
          {state === "uploading" && <UploadProgress percent={percent} onCancel={cancel} />}
          {error && <p className="text-xs text-danger" role="alert">{error}</p>}
          <div>
            <label className="label" htmlFor={`${id}-note`}>Nota para el artista (opcional)</label>
            <input id={`${id}-note`} className="input" maxLength={500} value={text} onChange={(e) => setText(e.target.value)} />
          </div>
          <p className="help">No lo publiques todavía: el artista lo ve aquí y, cuando lo aprueba, lo publicas.</p>
        </>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn-primary text-xs" disabled={pending || (kind === "script" ? text.trim().length < 20 : !file)} onClick={send}>
          {pending ? "Enviando…" : kind === "script" ? "Enviar guion" : "Enviar borrador"}
        </button>
        <FormMessage msg={msg} className="text-xs" />
      </div>
    </div>
  );
}
