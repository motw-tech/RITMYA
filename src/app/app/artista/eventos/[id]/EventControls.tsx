"use client";
import { useState, useTransition } from "react";
import { Icon } from "@/components/app/icons";
import { EVENT_LIMITS, MIN_EVENT_REASON } from "@/lib/events";
import { cancelEventOrg, closeEventOrg, decideEventApplicationOrg, messageAcceptedOrg, removeAcceptedOrg, type Result } from "../actions";
import { READ_ONLY_HINT, ResultMsg, usePanel } from "../../PanelContext";

type Msg = { ok: boolean; text: string } | null;

function useRun() {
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

/** Aceptar o rechazar una solicitud pendiente. `acceptBlocked`: motivo por el que no se puede aceptar (sin plazas…). */
export function ApplicationDecision({ applicationId, name, acceptBlocked, blocked }: { applicationId: string; name: string; acceptBlocked: string | null; blocked: string | null }) {
  const { readOnly } = usePanel();
  const [arm, setArm] = useState<"accept" | "reject" | null>(null);
  const { pending, msg, run } = useRun();
  if (readOnly) return <p className="text-xs text-muted">{READ_ONLY_HINT}.</p>;
  if (blocked) return <p className="text-xs text-muted">{blocked}</p>;
  return (
    <div className="space-y-2 text-xs">
      {!arm ? (
        <div className="flex flex-wrap items-center gap-1.5">
          {!acceptBlocked && <button type="button" className="btn-primary min-h-11 text-xs" onClick={() => setArm("accept")}><Icon name="check" size={12} /> Aceptar</button>}
          <button type="button" className="btn-ghost min-h-11 text-xs text-danger" onClick={() => setArm("reject")}>Rechazar</button>
          {acceptBlocked && <span className="text-muted">{acceptBlocked}</span>}
        </div>
      ) : (
        <div role="group" aria-label="Confirmación" className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-foreground/[0.03] px-3 py-2" onKeyDown={(e) => e.key === "Escape" && setArm(null)}>
          <span className="text-foreground/80">{arm === "accept" ? <>¿Aceptar a <strong className="text-foreground">{name}</strong>? Ocupa una plaza y le avisamos por email.</> : <>¿Rechazar la solicitud de <strong className="text-foreground">{name}</strong>? Le avisamos por email.</>}</span>
          <button type="button" autoFocus className={`btn-primary min-h-11 text-xs ${arm === "reject" ? "bg-danger" : ""}`} disabled={pending} aria-busy={pending} onClick={() => run(() => decideEventApplicationOrg({ application_id: applicationId, accept: arm === "accept" }), () => setArm(null))}>{pending ? "Guardando…" : arm === "accept" ? "Sí, aceptar" : "Sí, rechazar"}</button>
          <button type="button" className="btn-ghost min-h-11 text-xs" onClick={() => setArm(null)}>No</button>
        </div>
      )}
      <ResultMsg msg={msg} />
    </div>
  );
}

/** Cancelar (con motivo, avisa a los aceptados) y cerrar el evento. */
export function EventActions({ eventId, cancelNo, closeNo, accepted, pending: pendingApps }: { eventId: string; cancelNo: string | null; closeNo: string | null; accepted: number; pending: number }) {
  const { readOnly } = usePanel();
  const [arm, setArm] = useState<"cancel" | "close" | null>(null);
  const [reason, setReason] = useState("");
  const { pending, msg, run } = useRun();
  if (readOnly) return <p className="text-xs text-muted">{READ_ONLY_HINT}: no se puede cambiar nada.</p>;
  if (cancelNo && closeNo) return <p className="text-xs text-muted">{cancelNo}</p>;
  return (
    <div className="space-y-3 text-sm">
      {!arm && (
        <div className="flex flex-wrap gap-2">
          {!closeNo && <button type="button" className="btn-secondary min-h-11 text-xs" onClick={() => setArm("close")}>Cerrar el evento</button>}
          {!cancelNo && <button type="button" className="btn-ghost min-h-11 text-xs text-danger" onClick={() => setArm("cancel")}>Cancelar el evento</button>}
        </div>
      )}
      {arm === "close" && (
        <div role="group" aria-label="Confirmación" className="space-y-2 rounded-xl border border-border bg-foreground/[0.03] p-3 text-xs" onKeyDown={(e) => e.key === "Escape" && setArm(null)}>
          <p className="text-foreground/80">Ya no entrarán más solicitudes.{pendingApps ? ` Las ${pendingApps} pendientes se cierran y les avisamos.` : ""} Los aceptados siguen aceptados.</p>
          <div className="flex gap-2">
            <button type="button" autoFocus className="btn-primary min-h-11 text-xs" disabled={pending} aria-busy={pending} onClick={() => run(() => closeEventOrg({ event_id: eventId }), () => setArm(null))}>{pending ? "Guardando…" : "Sí, cerrar"}</button>
            <button type="button" className="btn-ghost min-h-11 text-xs" onClick={() => setArm(null)}>No</button>
          </div>
        </div>
      )}
      {arm === "cancel" && (
        <div role="group" aria-label="Cancelar el evento" className="space-y-2 rounded-xl border border-danger/40 bg-danger/10 p-3 text-xs" onKeyDown={(e) => e.key === "Escape" && setArm(null)}>
          <p className="font-semibold">¿Cancelar el evento?</p>
          <p className="text-foreground/80">{accepted ? `Avisamos por email a los ${accepted} creadores aceptados` : "No hay creadores aceptados todavía"}{pendingApps ? ` y a los ${pendingApps} que esperan respuesta` : ""}. No se puede deshacer.</p>
          <label className="label" htmlFor="ev-cancel-reason">Motivo (lo verán los creadores)</label>
          <textarea id="ev-cancel-reason" className="input min-h-16" value={reason} minLength={MIN_EVENT_REASON} maxLength={EVENT_LIMITS.reason} onChange={(e) => setReason(e.target.value)} />
          <div className="flex gap-2">
            <button type="button" className="btn-secondary min-h-11 text-xs text-danger" disabled={pending || reason.trim().length < MIN_EVENT_REASON} aria-busy={pending} onClick={() => run(() => cancelEventOrg({ event_id: eventId, reason }), () => setArm(null))}>{pending ? "Guardando…" : "Sí, cancelar el evento"}</button>
            <button type="button" className="btn-ghost min-h-11 text-xs" onClick={() => setArm(null)}>No</button>
          </div>
        </div>
      )}
      <ResultMsg msg={msg} />
    </div>
  );
}

/** Quitar a un creador aceptado, con motivo (#428). `blocked`: por qué no se puede (evento empezado…). */
export function RemoveAccepted({ applicationId, name, blocked }: { applicationId: string; name: string; blocked: string | null }) {
  const { readOnly } = usePanel();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const { pending, msg, run } = useRun();
  if (readOnly || blocked) return null;
  if (!open) return <button type="button" className="btn-ghost min-h-11 text-xs text-danger" onClick={() => setOpen(true)}>Quitar</button>;
  return (
    <div role="group" aria-label={`Quitar a ${name}`} className="w-full space-y-2 rounded-xl border border-danger/40 bg-danger/10 p-3 text-xs" onKeyDown={(e) => e.key === "Escape" && setOpen(false)}>
      <label className="label" htmlFor={`rm-${applicationId}`}>Motivo (se lo enviamos a {name})</label>
      <textarea id={`rm-${applicationId}`} autoFocus className="input min-h-16" value={reason} maxLength={EVENT_LIMITS.reason} onChange={(e) => setReason(e.target.value)} placeholder="Ha cambiado el aforo, no ha confirmado la asistencia…" />
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn-primary min-h-11 bg-danger text-xs" disabled={pending || reason.trim().length < MIN_EVENT_REASON} aria-busy={pending} onClick={() => run(() => removeAcceptedOrg({ application_id: applicationId, reason }), () => setOpen(false))}>{pending ? "Guardando…" : "Sí, quitar y liberar la plaza"}</button>
        <button type="button" className="btn-ghost min-h-11 text-xs" onClick={() => setOpen(false)}>No</button>
      </div>
      <ResultMsg msg={msg} />
    </div>
  );
}

/** Escribir a todos los creadores aceptados (#428): les llega por email y lo ven en la ficha del evento. */
export function MessageAccepted({ eventId, accepted, blocked }: { eventId: string; accepted: number; blocked: string | null }) {
  const { readOnly } = usePanel();
  const [text, setText] = useState("");
  const { pending, msg, run } = useRun();
  if (readOnly) return <p className="text-xs text-muted">{READ_ONLY_HINT}.</p>;
  if (blocked) return <p className="text-xs text-muted">{blocked}</p>;
  return (
    <div className="space-y-2 text-xs">
      <label className="label" htmlFor={`msg-${eventId}`}>Escribir a los {accepted} aceptado{accepted === 1 ? "" : "s"}</label>
      <textarea id={`msg-${eventId}`} className="input min-h-24" value={text} maxLength={EVENT_LIMITS.orgMessage} onChange={(e) => setText(e.target.value)} placeholder="Hora de llegada, acreditación, qué traer, cambios de última hora…" aria-describedby={`msg-${eventId}-help`} />
      <p id={`msg-${eventId}-help`} className="text-muted">Les llega por email y lo ven en la ficha del evento. No compartimos vuestros emails ni teléfonos. {text.length} / {EVENT_LIMITS.orgMessage}</p>
      <button type="button" className="btn-primary min-h-11 text-xs" disabled={pending || text.trim().length < MIN_EVENT_REASON} aria-busy={pending} onClick={() => run(() => messageAcceptedOrg({ event_id: eventId, message: text }), () => setText(""))}>{pending ? "Enviando…" : "Enviar mensaje"}</button>
      <ResultMsg msg={msg} />
    </div>
  );
}
