"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { resolveReferralOrphan } from "./conciliacion-actions";

/** Marcar como compensada una comisión de referido huérfana, con una nota de lo que se ha hecho (el ajuste). */
export function ResolveReferralOrphan({ id }: { id: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (!open) return <button className="btn-secondary text-xs" onClick={() => setOpen(true)}>Marcar resuelta</button>;
  return (
    <div className="flex flex-wrap items-center justify-end gap-1.5 text-xs">
      <input className="input max-w-64 text-xs" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Cómo se ha compensado (ajuste…)" aria-label="Nota de la resolución" maxLength={500} />
      <button className="btn-primary text-xs" disabled={pending || note.trim().length < 3} onClick={() => start(async () => { const r = await resolveReferralOrphan({ id, note }); if (r.ok) { setOpen(false); router.refresh(); } else setMsg(r.error ?? "Error"); })}>
        {pending ? "Guardando…" : "Resolver"}
      </button>
      <button className="btn-ghost text-xs" onClick={() => setOpen(false)}>Cancelar</button>
      {msg && <span role="alert" className="text-danger">{msg}</span>}
    </div>
  );
}
