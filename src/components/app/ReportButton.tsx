"use client";
import { useId, useState, useTransition } from "react";
import { reportContent } from "@/app/app/report-actions";
import { REPORT_REASONS, type ReportTarget } from "@/lib/reports";

/**
 * «Reportar» (App Store 1.2): un enlace discreto que abre un pequeño formulario con el motivo y, si se quiere, un
 * comentario. El aviso llega a la bandeja del admin. Desde el 06/12/2026 (C8 / A12 de la auditoría de Joan, decisión 2)
 * solo sale en la app de iOS: en la web no hay ni «Denunciar» ni «Bloquear».
 */
export function ReportButton({ target, id, label = "Reportar" }: { target: ReportTarget; id: string; label?: string }) {
  const uid = useId();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [details, setDetails] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  if (msg?.ok) return <p className="text-xs text-subtle" role="status">{msg.text}</p>;
  if (!open) {
    return (
      <button type="button" className="text-xs text-subtle underline-offset-2 hover:text-foreground hover:underline" onClick={() => setOpen(true)}>
        {label}
      </button>
    );
  }
  return (
    <div className="space-y-2 rounded-xl border border-border bg-background p-3 text-xs" role="group" aria-labelledby={`${uid}-t`}>
      <p id={`${uid}-t`} className="font-semibold">{target === "campaign" ? "Reportar esta campaña" : "Reportar a este creador"}</p>
      <label className="sr-only" htmlFor={`${uid}-r`}>Motivo</label>
      <select id={`${uid}-r`} className="input text-xs" value={reason} onChange={(e) => setReason(e.target.value)}>
        <option value="">Elige un motivo…</option>
        {REPORT_REASONS.map((r) => (
          <option key={r.value} value={r.value}>{r.label}</option>
        ))}
      </select>
      <label className="sr-only" htmlFor={`${uid}-d`}>Comentario (opcional)</label>
      <textarea id={`${uid}-d`} className="input min-h-16 text-xs" maxLength={1000} placeholder="Cuéntanos qué ha pasado (opcional)" value={details} onChange={(e) => setDetails(e.target.value)} />
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className="btn-primary text-xs"
          disabled={pending || !reason}
          onClick={() =>
            start(async () => {
              const r = await reportContent({ target, id, reason, details });
              setMsg(r.ok ? { ok: true, text: "Gracias. Lo revisaremos." } : { ok: false, text: r.error ?? "No se ha podido enviar." });
            })
          }
        >
          {pending ? "Enviando…" : "Enviar"}
        </button>
        <button type="button" className="btn-ghost text-xs" onClick={() => setOpen(false)} disabled={pending}>Cancelar</button>
        {msg && !msg.ok && <span role="alert" className="text-danger">{msg.text}</span>}
      </div>
    </div>
  );
}
