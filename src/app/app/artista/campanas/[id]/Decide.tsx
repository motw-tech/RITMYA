"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Icon } from "@/components/app/icons";
import { decideCampaign } from "../../actions";

export function Decide({ campaignId, status, note }: { campaignId: string; status: string; note: string }) {
  const router = useRouter();
  const [text, setText] = useState(note);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [armCancel, setArmCancel] = useState(false);
  const [pending, start] = useTransition();
  const run = (decision: "approve" | "cancel" | "note") =>
    start(async () => {
      const r = await decideCampaign({ campaign_id: campaignId, decision, note: text });
      setMsg(r.ok ? { ok: true, text: decision === "approve" ? `Campaña aprobada. Los creadores ya pueden apuntarse.${r.info ? ` ${r.info}` : ""}` : decision === "cancel" ? "Campaña cancelada." : "Detalles guardados." } : { ok: false, text: r.error ?? "Error" });
      if (r.ok) {
        setArmCancel(false);
        router.refresh();
      }
    });
  const closed = status === "finished" || status === "cancelled";
  return (
    <div className="space-y-3">
      <div>
        <label className="label" htmlFor="note">Detalles o comentarios para Viralizamos</label>
        <textarea id="note" className="input min-h-24" value={text} onChange={(e) => setText(e.target.value)} placeholder="Ej.: usar el estribillo a partir del segundo 32, evitar vídeos de humor negro, etiquetar @artista…" disabled={closed} />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {status === "pending_approval" && (
          <button className="btn-primary" disabled={pending} onClick={() => run("approve")}>
            <Icon name="check" size={16} /> {pending ? "…" : "Aprobar campaña"}
          </button>
        )}
        {!closed && (
          <button className="btn-secondary text-sm" disabled={pending} onClick={() => run("note")}>Guardar detalles</button>
        )}
        {!closed && !armCancel && <button className="btn-ghost text-sm text-danger" disabled={pending} onClick={() => setArmCancel(true)}>Cancelar campaña</button>}
        {armCancel && (
          <span className="flex items-center gap-2 text-xs">
            <span className="text-white/60">¿Seguro? Se avisa a Viralizamos.</span>
            <button className="btn-secondary text-xs text-danger" disabled={pending} onClick={() => run("cancel")}>Sí, cancelar</button>
            <button className="btn-ghost text-xs" onClick={() => setArmCancel(false)}>No</button>
          </span>
        )}
      </div>
      {msg && <p className={`text-sm ${msg.ok ? "text-ok" : "text-danger"}`}>{msg.text}</p>}
    </div>
  );
}
