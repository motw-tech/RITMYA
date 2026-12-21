"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { EVENT_LIMITS, MIN_EVENT_REASON } from "@/lib/events";
import { cancelEventAdmin, publishEvent, returnEvent } from "./actions";

type R = { ok: boolean; error?: string; info?: string };

function useRun() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const run = (fn: () => Promise<R>) =>
    start(async () => {
      const r = await fn();
      setMsg({ ok: r.ok, text: r.ok ? r.info ?? "Hecho." : r.error ?? "Error" });
      if (r.ok) router.refresh();
    });
  const out = msg ? <span role={msg.ok ? "status" : "alert"} className={`text-xs ${msg.ok ? "text-ok" : "text-danger"}`}>{msg.text}</span> : null;
  return { pending, run, out };
}

/** Publicar o devolver con nota un evento en revisión (como las campañas en revisión). */
export function EventReviewButtons({ id, version }: { id: string; /** updated_at de lo que se está viendo. */ version: string }) {
  const { pending, run, out } = useRun();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  return (
    <div className="flex flex-wrap items-center gap-1">
      <button type="button" className="btn-primary px-3 text-xs" disabled={pending} onClick={() => run(() => publishEvent({ id, version }))}>Publicar</button>
      {!open ? (
        <button type="button" className="btn-secondary px-3 text-xs" onClick={() => setOpen(true)}>Pedir cambios</button>
      ) : (
        <>
          <label className="sr-only" htmlFor={`evr-${id}`}>Qué tienen que cambiar</label>
          <input id={`evr-${id}`} className="input max-w-64 text-xs" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Qué tienen que cambiar" maxLength={EVENT_LIMITS.reviewNote} />
          <button type="button" className="btn-secondary px-3 text-xs" disabled={pending || note.trim().length < MIN_EVENT_REASON} onClick={() => run(() => returnEvent({ id, note }))}>Enviar</button>
        </>
      )}
      {out}
    </div>
  );
}

/** Cancelar el evento con motivo (avisa a la organización y a los aceptados). */
export function EventCancelButton({ id }: { id: string }) {
  const { pending, run, out } = useRun();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  if (!open) return <button type="button" className="btn-secondary text-xs text-danger" onClick={() => setOpen(true)}>Cancelar el evento</button>;
  return (
    <div className="space-y-2 rounded-lg border border-danger/40 bg-danger/5 p-3 text-xs">
      <label className="label" htmlFor={`evc-${id}`}>Motivo (lo verán la organización y los creadores)</label>
      <textarea id={`evc-${id}`} className="input min-h-16" value={reason} maxLength={EVENT_LIMITS.reason} onChange={(e) => setReason(e.target.value)} />
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="rounded-full bg-danger px-3 py-1 font-semibold text-white disabled:opacity-60" disabled={pending || reason.trim().length < MIN_EVENT_REASON} onClick={() => run(() => cancelEventAdmin({ id, reason }))}>{pending ? "…" : "Sí, cancelar"}</button>
        <button type="button" className="btn-ghost px-2 text-xs" onClick={() => setOpen(false)}>No</button>
        {out}
      </div>
    </div>
  );
}
