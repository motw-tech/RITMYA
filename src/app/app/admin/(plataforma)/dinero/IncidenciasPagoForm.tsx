"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { resolvePaymentIncident } from "./incidencias-actions";

/** Marcar una incidencia de la pasarela como resuelta, con una nota de lo que se ha hecho (#309). */
export function ResolveIncident({ id }: { id: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (!open) return <button className="btn-secondary text-xs" onClick={() => setOpen(true)}>Marcar resuelta</button>;
  return (
    <div className="flex flex-wrap items-center justify-end gap-1.5 text-xs">
      <input className="input max-w-64 text-xs" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Qué se ha hecho (ajuste, devolución…)" aria-label="Nota de la resolución" maxLength={500} />
      <button className="btn-primary text-xs" disabled={pending || note.trim().length < 3} onClick={() => start(async () => { const r = await resolvePaymentIncident({ id, note }); if (r.ok) { setOpen(false); router.refresh(); } else setMsg(r.error ?? "Error"); })}>
        {pending ? "Guardando…" : "Resolver"}
      </button>
      <button className="btn-ghost text-xs" onClick={() => setOpen(false)}>Cancelar</button>
      {msg && <span role="alert" className="text-danger">{msg}</span>}
    </div>
  );
}
