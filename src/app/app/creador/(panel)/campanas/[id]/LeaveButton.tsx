"use client";
import { useId, useState, useTransition } from "react";
import { FormMessage } from "@/components/app/creator/FormMessage";
import type { Msg } from "@/lib/creator/result";
import { withdrawApplication } from "../actions";

/** Único control para retirar la propuesta o dejar la campaña, siempre con confirmación y motivo opcional (#121). */
export function LeaveButton({ campaignId, accepted, payOn = "approval" }: { campaignId: string; accepted: boolean; payOn?: "approval" | "publication" }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  if (!open) return <button type="button" className="vz-text-btn text-xs text-dim hover:text-danger" onClick={() => setOpen(true)}>{accepted ? "Dejar la campaña" : "Retirar mi propuesta"}</button>;
  return (
    <div className="rounded-xl border border-danger/40 bg-danger/10 p-3 text-xs" role="group" aria-labelledby={`${id}-q`}>
      <p id={`${id}-q`} className="font-semibold">{accepted ? "¿Seguro que quieres dejar la campaña?" : "¿Retirar tu propuesta?"}</p>
      <p className="mt-1 text-subtle">
        {accepted
          ? `${payOn === "publication" ? "Tus borradores aprobados siguen en pie: publícalos y pega el enlace para cobrarlos." : "Los vídeos ya aprobados se mantienen pagados."} Los que estén en revisión o con cambios pedidos se descartan. Avisamos al artista. Dejar campañas sin motivo puede suponer un aviso.`
          : "El artista dejará de verla. Si tenías una contraoferta, se pierde. Podrás volver a proponer mientras la campaña siga abierta."}
      </p>
      <label className="label mt-2" htmlFor={`${id}-reason`}>Motivo (opcional)</label>
      <input id={`${id}-reason`} className="input" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />
      <div className="mt-2 flex gap-2">
        <button type="button" className="btn-secondary text-xs text-danger" disabled={pending} onClick={() => start(async () => { const r = await withdrawApplication({ campaign_id: campaignId, reason }); if (r.ok) setOpen(false); else setMsg({ ok: false, text: r.error ?? "No se ha podido completar." }); })}>{pending ? "…" : accepted ? "Sí, dejar la campaña" : "Sí, retirar"}</button>
        <button type="button" className="btn-ghost text-xs" disabled={pending} onClick={() => setOpen(false)}>No</button>
      </div>
      <FormMessage msg={msg} className="mt-1 text-xs" />
    </div>
  );
}
