"use client";
import { useActionState, useState } from "react";
import type { ActionState } from "@/lib/action-state";
import { FormMsg } from "@/components/app/FormMsg";
import { LinkResult } from "../artistas/OrgForms";
import { inviteFromMessage, replyToMessage, setHandled } from "./actions";

/** Responder desde el admin (#177). */
export function ReplyForm({ id, name }: { id: string; name: string }) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState(replyToMessage, {} as ActionState);
  if (state.ok) return <FormMsg state={state} okText="" />;
  if (!open) return <button type="button" className="btn-secondary text-xs" onClick={() => setOpen(true)}>Responder</button>;
  return (
    <form action={action} className="w-full space-y-2">
      <input type="hidden" name="id" value={id} />
      <label className="label" htmlFor={`reply-${id}`}>Respuesta a {name} (le llega por correo; si contesta, va al email de soporte)</label>
      <textarea id={`reply-${id}`} name="body" className="input min-h-28" required minLength={2} />
      <div className="flex flex-wrap items-center gap-2">
        <button className="btn-primary text-xs" disabled={pending}>{pending ? "Enviando…" : "Enviar respuesta"}</button>
        <button type="button" className="btn-ghost text-xs" onClick={() => setOpen(false)}>Cancelar</button>
      </div>
      <FormMsg state={state} />
    </form>
  );
}

/** Marcar gestionado o reabrir. */
export function HandledButton({ id, handled }: { id: string; handled: boolean }) {
  const [state, action, pending] = useActionState(setHandled, {} as ActionState);
  return (
    <form action={action} className="inline-flex flex-wrap items-center gap-2">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="handled" value={handled ? "0" : "1"} />
      <button className="btn-ghost text-xs" disabled={pending}>{handled ? "Reabrir" : "Cerrar sin responder"}</button>
      <FormMsg state={state} okText="" />
    </form>
  );
}

/** «Invitar al equipo»: invita directamente a la persona pedida. */
export function InviteFromMessage({ id, who }: { id: string; who: string }) {
  const [state, action, pending] = useActionState(inviteFromMessage, {} as ActionState);
  if (state.link) return <LinkResult link={state.link} name={state.name ?? ""} email={state.email ?? ""} info={state.info} />;
  return (
    <form action={action} className="inline-flex flex-wrap items-center gap-2">
      <input type="hidden" name="id" value={id} />
      <button className="btn-primary text-xs" disabled={pending}>{pending ? "Invitando…" : `Invitar a ${who}`}</button>
      <FormMsg state={state} />
    </form>
  );
}
