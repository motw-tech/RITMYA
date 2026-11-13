"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { approveCampaignReview, decideBudgetRequest, decideChangeRequest, returnCampaignReview } from "./revision-actions";
import { FORMAT_INFO, isFormat } from "@/lib/campaign-formats";

type R = { ok: boolean; error?: string; info?: string; confirm?: string };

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

/**
 * `warning`: aviso que hay que confirmar antes de publicar (p. ej. la organización está en pausa).
 * `formatCpms`: CPM por formato con el que se publica (13/11/2026), ya relleno con el guardado o los de Parámetros;
 * Ritmya lo puede cambiar aquí mismo. Sin él (campañas anteriores), se publica como antes.
 */
export function CampaignReviewButtons({ id, warning, formatCpms }: { id: string; warning?: string; formatCpms?: Record<string, number> }) {
  const { pending, run, out } = useRun();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [cpms, setCpms] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(formatCpms ?? {}).map(([k, v]) => [k, String(v)])));
  const publish = () => approveCampaignReview({ id, cpm_by_format: formatCpms ? Object.fromEntries(Object.entries(cpms).map(([k, v]) => [k, Number(v.replace(",", "."))])) : undefined });
  const cpmInputs = formatCpms && Object.keys(formatCpms).length > 0 && (
    <span className="flex w-full flex-wrap items-center gap-2 text-xs">
      <span className="text-muted">CPM:</span>
      {Object.keys(formatCpms).filter(isFormat).map((f) => (
        <label key={f} className="flex items-center gap-1">
          {FORMAT_INFO[f].label}
          <input className="input w-20 px-2 py-1 text-xs" type="number" inputMode="decimal" step="0.01" min={0.1} max={1000} value={cpms[f] ?? ""} onChange={(e) => setCpms((x) => ({ ...x, [f]: e.target.value }))} aria-label={`CPM de ${FORMAT_INFO[f].label}`} />
        </label>
      ))}
    </span>
  );
  if (confirming) {
    return (
      <div className="flex flex-wrap items-center gap-1">
        <span className="w-full text-xs text-warn">{warning}</span>
        <button type="button" className="btn-primary px-3 text-xs" disabled={pending} onClick={() => { setConfirming(false); run(publish); }}>Sí, publicar</button>
        <button type="button" className="btn-ghost px-2 text-xs" onClick={() => setConfirming(false)}>Cancelar</button>
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-1">
      {cpmInputs}
      <button type="button" className="btn-primary px-3 text-xs" disabled={pending} onClick={() => (warning ? setConfirming(true) : run(publish))}>Publicar</button>
      {!open ? (
        <button type="button" className="btn-secondary px-3 text-xs" onClick={() => setOpen(true)}>Pedir cambios</button>
      ) : (
        <>
          <label className="sr-only" htmlFor={`rv-${id}`}>Qué tienen que cambiar</label>
          <input id={`rv-${id}`} className="input max-w-64 text-xs" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Qué tienen que cambiar" maxLength={1000} />
          <button type="button" className="btn-secondary px-3 text-xs" disabled={pending || note.trim().length < 5} onClick={() => run(() => returnCampaignReview({ id, note }))}>Enviar</button>
        </>
      )}
      {out}
    </div>
  );
}

export function ChangeRequestButtons({ id }: { id: string }) {
  const { pending, run, out } = useRun();
  const [note, setNote] = useState("");
  return (
    <div className="flex flex-wrap items-center gap-1">
      <label className="sr-only" htmlFor={`cr-${id}`}>Nota para la organización</label>
      <input id={`cr-${id}`} className="input max-w-56 text-xs" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Nota (opcional)" maxLength={1000} />
      <button type="button" className="btn-primary px-3 text-xs" disabled={pending} onClick={() => run(() => decideChangeRequest({ id, approve: true, note }))}>Aplicar</button>
      <button type="button" className="btn-ghost px-2 text-xs text-danger" disabled={pending} onClick={() => run(() => decideChangeRequest({ id, approve: false, note }))}>Rechazar</button>
      {out}
    </div>
  );
}

/** `canApply`: «Aplicar ya» exige «Mover dinero» (decideBudgetRequest); sin él solo se puede anular. */
export function BudgetRequestButtons({ id, canApply = true }: { id: string; canApply?: boolean }) {
  const { pending, run, out } = useRun();
  const [note, setNote] = useState("");
  // Aviso si, aun con el crédito permitido, no habrá saldo para pagar los vídeos (#316): se aplica solo si se confirma.
  const [warning, setWarning] = useState<string | null>(null);
  const apply = (confirmed: boolean) =>
    run(async () => {
      const r = await decideBudgetRequest({ id, apply: true, confirmed });
      if (r.confirm) {
        // No es un error: falta saldo y se pide confirmar (antes salía en rojo «Confirma para aplicarla» y parecía que
        // no dejaba aplicarla, tarea del 12/11/2026).
        setWarning(r.confirm);
        return { ok: true, info: "" };
      }
      setWarning(null);
      return r;
    });
  return (
    <div className="flex flex-wrap items-center gap-1">
      {canApply ? (
        <button type="button" className="btn-secondary px-3 text-xs" disabled={pending} onClick={() => apply(false)} title="Aplica la ampliación aunque falte saldo (crédito acordado)">Aplicar ya</button>
      ) : (
        <span className="text-xs text-muted">Aplicarla sin el ingreso exige «Mover dinero».</span>
      )}
      <label className="sr-only" htmlFor={`br-${id}`}>Motivo para la organización si la anulas</label>
      <input id={`br-${id}`} className="input max-w-56 text-xs" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Motivo si la anulas (opcional)" maxLength={1000} />
      <button type="button" className="btn-ghost px-2 text-xs text-danger" disabled={pending} onClick={() => run(() => decideBudgetRequest({ id, apply: false, note }))}>Anular</button>
      {warning ? (
        <span className="flex w-full flex-col gap-2 rounded-lg border border-warn/40 bg-warn/10 p-2 text-xs">
          <span><strong>Falta saldo para esta ampliación.</strong> {warning}</span>
          <span className="flex gap-2">
            <button type="button" className="btn-primary px-3 text-xs" disabled={pending} onClick={() => apply(true)}>Sí, aplicarla igualmente</button>
            <button type="button" className="btn-ghost px-2 text-xs" disabled={pending} onClick={() => setWarning(null)}>Cancelar</button>
          </span>
        </span>
      ) : (
        out
      )}
    </div>
  );
}
