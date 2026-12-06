"use client";
import { useActionState, useTransition, useState } from "react";
import type { ActionState } from "@/lib/action-state";
import { ConfirmButton } from "@/components/app/ConfirmButton";
import { FormMsg } from "@/components/app/FormMsg";
import { setReviewStatus } from "./creadores/actions";
import { recheckHealth, resolvePublicationNote, retryEmail, resolveReport } from "./inbox-actions";

/**
 * Aprobar / pedir cambios / rechazar desde la bandeja, sin entrar en la ficha (#183): «Pedir cambios» exige nota y
 * envía siempre el correo de cambios; «Rechazar» es aparte y pide confirmación.
 */
export function QuickReview({ creatorId, name }: { creatorId: string; name: string }) {
  const [state, action, pending] = useActionState(setReviewStatus, {} as ActionState);
  if (state.ok) return <FormMsg state={state} />;
  return (
    <form action={action} className="flex flex-wrap items-center gap-1.5" noValidate>
      <input type="hidden" name="id" value={creatorId} />
      <button name="status" value="approved" className="btn-primary px-3 text-xs" disabled={pending}>{pending ? "…" : "Aprobar"}</button>
      <label className="sr-only" htmlFor={`note-${creatorId}`}>Qué debe cambiar {name}</label>
      <input id={`note-${creatorId}`} name="note" className="input max-w-44 text-xs" placeholder="Qué debe cambiar" aria-invalid={state.fieldErrors?.note ? true : undefined} />
      <button name="status" value="changes" className="btn-secondary px-3 text-xs" disabled={pending}>Pedir cambios</button>
      <ConfirmButton label="Rechazar" name="status" value="rejected" danger className="btn-ghost px-2 text-xs" pending={pending} confirmLabel="Sí, rechazar" effect={`Rechazo definitivo: ${name} recibirá «No hemos podido aprobar tu perfil».`} />
      {state.confirm && (
        <span className="flex w-full flex-wrap items-center gap-2 text-xs">
          <span className="text-warn">{state.confirm}</span>
          <input type="hidden" name="force" value="1" />
          {state.fieldErrors?.min_note !== undefined && (
            <>
              <label className="sr-only" htmlFor={`min-note-${creatorId}`}>Motivo de la excepción (interno)</label>
              <input id={`min-note-${creatorId}`} name="min_note" className="input max-w-64 text-xs" maxLength={500} placeholder="Motivo de la excepción (interno)" aria-invalid aria-describedby={`min-note-err-${creatorId}`} />
              <span id={`min-note-err-${creatorId}`} className="text-danger">{state.fieldErrors.min_note}</span>
            </>
          )}
          <button name="status" value="approved" className="btn-primary px-3 text-xs" disabled={pending}>Sí, aprobar igualmente</button>
        </span>
      )}
      <FormMsg state={state} className="w-full" />
    </form>
  );
}

/** Reintentar un correo que falló (registro de envíos, #172). */
export function RetryEmailButton({ id }: { id: number }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<ActionState>({});
  if (msg.ok) return <FormMsg state={msg} okText="Enviado." />;
  return (
    <span className="inline-flex items-center gap-2">
      <button type="button" className="btn-ghost px-2 text-xs" disabled={pending} onClick={() => start(async () => setMsg(await retryEmail(id)))}>
        {pending ? "Enviando…" : "Reintentar"}
      </button>
      <FormMsg state={msg} />
    </span>
  );
}

/** Vuelve a comprobar la configuración (la comprobación se guarda 5 minutos). */
export function RecheckHealthButton() {
  const [pending, start] = useTransition();
  return (
    <button type="button" className="btn-ghost px-2 text-xs" disabled={pending} onClick={() => start(async () => { await recheckHealth(); })}>
      {pending ? "Comprobando…" : "Volver a comprobar"}
    </button>
  );
}

/** Cierra una denuncia con una nota opcional de lo que se ha hecho. */
/** Marca como revisada una nota interna de una publicación aprobada con dudas (AD4). */
export function ResolvePublicationNoteButton({ id }: { id: string }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<ActionState>({});
  if (msg.ok) return <FormMsg state={msg} okText="Revisada." />;
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button type="button" className="btn-secondary text-xs" disabled={pending} onClick={() => start(async () => setMsg(await resolvePublicationNote(id)))}>
        {pending ? "Guardando…" : "Marcar como revisada"}
      </button>
      <FormMsg state={msg} />
    </span>
  );
}

export function ResolveReportButton({ id }: { id: string }) {
  const [pending, start] = useTransition();
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState<ActionState>({});
  if (msg.ok) return <FormMsg state={msg} okText="Cerrada." />;
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <input className="input w-48 text-xs" maxLength={500} placeholder="Qué se ha hecho (opcional)" aria-label="Qué se ha hecho" value={note} onChange={(e) => setNote(e.target.value)} />
      <button type="button" className="btn-secondary text-xs" disabled={pending} onClick={() => start(async () => setMsg(await resolveReport(id, note)))}>
        {pending ? "Cerrando…" : "Cerrar denuncia"}
      </button>
      <FormMsg state={msg} />
    </span>
  );
}
