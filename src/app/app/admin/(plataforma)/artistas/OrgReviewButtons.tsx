"use client";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { reviewOrganization } from "./actions";

/**
 * Aceptar o rechazar una cuenta de artista dada de alta desde el registro público. Rechazar pide confirmación y un motivo
 * opcional, que le llega al artista en el aviso y el email (UI-23, auditoría 17/12/2026).
 */
export function OrgReviewButtons({ id, status }: { id: string; status: string }) {
  const router = useRouter();
  const reasonId = useId();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const act = (decision: "approved" | "rejected") =>
    start(async () => {
      setError(null);
      const r = await reviewOrganization({ id, decision, reason: decision === "rejected" ? reason : undefined });
      if (!r.ok) setError(r.error ?? "No se ha podido guardar.");
      else {
        setRejecting(false);
        router.refresh();
      }
    });
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className={`badge ${status === "rejected" ? "bg-danger/15 text-danger" : "bg-warn/15 text-warn"}`}>{status === "rejected" ? "Rechazada" : "Pendiente de revisión"}</span>
        <button type="button" className="btn-primary" disabled={pending} onClick={() => act("approved")}>Aceptar cuenta</button>
        {status !== "rejected" && !rejecting && <button type="button" className="btn-ghost" disabled={pending} onClick={() => setRejecting(true)}>Rechazar…</button>}
        {error && <span role="alert" className="text-sm text-danger">{error}</span>}
      </div>
      {rejecting && (
        <div className="rounded-lg border border-danger/30 bg-danger/[.04] p-3">
          <label className="label" htmlFor={reasonId}>Motivo (opcional, lo verá el artista)</label>
          <textarea id={reasonId} className="input min-h-20" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Por ejemplo: no hemos podido comprobar que representas a este artista." />
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" className="btn-secondary !border-danger !text-danger" disabled={pending} onClick={() => act("rejected")}>{pending ? "Rechazando…" : "Rechazar la cuenta"}</button>
            <button type="button" className="btn-ghost" disabled={pending} onClick={() => setRejecting(false)}>Cancelar</button>
          </div>
        </div>
      )}
    </div>
  );
}
