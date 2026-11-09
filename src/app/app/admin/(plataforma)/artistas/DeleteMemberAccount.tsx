"use client";
import { useState, useTransition } from "react";
import { deleteMemberAccountAdmin } from "./actions";

/** Borrar la cuenta personal de una persona del equipo (desde el admin), con motivo. */
export function DeleteMemberAccount({ userId, name }: { userId: string; name: string }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  if (msg?.ok) return <span className="text-xs text-ok">{msg.text}</span>;
  if (!open) return <button type="button" className="btn-ghost px-2 text-xs text-danger" onClick={() => setOpen(true)}>Borrar su cuenta…</button>;
  return (
    <span className="flex flex-wrap items-center gap-2 text-xs">
      <input className="input w-48 text-xs" value={reason} onChange={(e) => setReason(e.target.value)} placeholder={`Motivo para borrar a ${name}`} maxLength={300} aria-label="Motivo" />
      <button type="button" className="btn-primary bg-danger text-xs hover:bg-danger" disabled={pending || reason.trim().length < 3} onClick={() => start(async () => { const r = await deleteMemberAccountAdmin(userId, reason); setMsg(r.ok ? { ok: true, text: r.info ?? "Cuenta borrada." } : { ok: false, text: r.error ?? "No se ha podido borrar." }); })}>
        {pending ? "Borrando…" : "Borrar definitivamente"}
      </button>
      <button type="button" className="btn-ghost text-xs" onClick={() => setOpen(false)} disabled={pending}>Cancelar</button>
      {msg && !msg.ok && <span role="alert" className="text-danger">{msg.text}</span>}
    </span>
  );
}
