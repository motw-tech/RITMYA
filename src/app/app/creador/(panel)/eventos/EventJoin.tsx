"use client";
import { useId, useState, useTransition } from "react";
import { FormMessage } from "@/components/app/creator/FormMessage";
import { Icon } from "@/components/app/icons";
import type { Msg } from "@/lib/creator/result";
import { EVENT_LIMITS } from "@/lib/events";
import { applyToEvent, withdrawFromEvent } from "./actions";

/** «Me apunto» con un mensaje opcional para la organización. `blocked`: por qué no puede apuntarse ahora. */
export function JoinEvent({ eventId, blocked }: { eventId: string; blocked: string | null }) {
  const id = useId();
  const [message, setMessage] = useState("");
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  if (blocked) return <p className="text-sm text-subtle">{blocked}</p>;
  return (
    <div className="space-y-2">
      <label className="label" htmlFor={`${id}-msg`}>Mensaje para la organización (opcional)</label>
      <textarea id={`${id}-msg`} className="input min-h-20" value={message} maxLength={EVENT_LIMITS.message} onChange={(e) => setMessage(e.target.value)} placeholder="Por qué te gustaría ir, qué contenido harías allí…" aria-describedby={`${id}-help`} />
      <p id={`${id}-help`} className="help">{message.length} / {EVENT_LIMITS.message}. La organización elige a quién acepta y te avisamos por email.</p>
      <button
        type="button"
        className="btn-primary min-h-11"
        disabled={pending}
        aria-busy={pending}
        onClick={() =>
          start(async () => {
            const r = await applyToEvent({ event_id: eventId, message });
            setMsg(r.ok ? { ok: true, text: "¡Apuntado! Te avisamos por email cuando la organización responda." } : { ok: false, text: r.error ?? "No se ha podido completar." });
          })
        }
      >
        <Icon name="ticket" size={16} /> {pending ? "Enviando…" : "Me apunto"}
      </button>
      <FormMessage msg={msg} />
    </div>
  );
}

/** Cancelar la solicitud (pendiente o aceptada) antes del evento, con confirmación. */
export function LeaveEvent({ eventId, accepted }: { eventId: string; accepted: boolean }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  if (!open) return <button type="button" className="vz-text-btn text-xs text-dim hover:text-danger" onClick={() => setOpen(true)}>{accepted ? "Ya no puedo ir: cancelar mi plaza" : "Cancelar mi solicitud"}</button>;
  return (
    <div className="rounded-xl border border-danger/40 bg-danger/10 p-3 text-xs" role="group" aria-labelledby={`${id}-q`} onKeyDown={(e) => e.key === "Escape" && setOpen(false)}>
      <p id={`${id}-q`} className="font-semibold">{accepted ? "¿Cancelar tu plaza?" : "¿Cancelar tu solicitud?"}</p>
      <p className="mt-1 text-subtle">{accepted ? "La plaza queda libre para otro creador y avisamos a la organización." : "La organización dejará de verla."} Podrás volver a apuntarte mientras queden plazas y no haya pasado la fecha límite.</p>
      <div className="mt-2 flex gap-2">
        <button type="button" autoFocus className="btn-secondary text-xs text-danger" disabled={pending} onClick={() => start(async () => { const r = await withdrawFromEvent({ event_id: eventId }); if (r.ok) setOpen(false); else setMsg({ ok: false, text: r.error ?? "No se ha podido completar." }); })}>{pending ? "…" : "Sí, cancelar"}</button>
        <button type="button" className="btn-ghost text-xs" onClick={() => setOpen(false)}>No</button>
      </div>
      <FormMessage msg={msg} className="mt-1 text-xs" />
    </div>
  );
}
