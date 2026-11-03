"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { withdrawApplication } from "../../actions";

export function LeaveButton({ campaignId, accepted }: { campaignId: string; accepted: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (!open) return <button className="text-xs text-white/40 hover:text-danger" onClick={() => setOpen(true)}>{accepted ? "Dejar la campaña" : "Retirar mi propuesta"}</button>;
  return (
    <div className="rounded-xl border border-danger/40 bg-danger/10 p-3 text-xs">
      <p className="font-semibold">{accepted ? "¿Seguro que quieres dejar la campaña?" : "¿Retirar tu propuesta?"}</p>
      {accepted && <p className="mt-1 text-white/60">Los vídeos ya aprobados se mantienen pagados; los que estén en revisión se descartan. Avisamos al artista. Dejar campañas sin motivo puede suponer un aviso.</p>}
      <input className="input mt-2" placeholder="Motivo (opcional)" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />
      <div className="mt-2 flex gap-2">
        <button className="btn-secondary text-xs text-danger" disabled={pending} onClick={() => start(async () => { const r = await withdrawApplication({ campaign_id: campaignId, reason }); if (r.ok) router.refresh(); else setErr(r.error ?? "Error"); })}>{pending ? "…" : accepted ? "Sí, dejar la campaña" : "Sí, retirar"}</button>
        <button className="btn-ghost text-xs" onClick={() => setOpen(false)}>No</button>
      </div>
      {err && <p className="mt-1 text-danger">{err}</p>}
    </div>
  );
}
