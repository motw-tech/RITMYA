"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Icon } from "@/components/app/icons";
import { formatEur } from "@/lib/pricing";
import { decideProposal, orgFileUrl, removeCreatorOrg, reviewVideoOrg, warnCreatorOrg } from "../../actions";

export function ProposalDecision({ applicationId, status, proposedCents }: { applicationId: string; status: string; proposedCents: number | null }) {
  const router = useRouter();
  const [mode, setMode] = useState<"idle" | "counter" | "reject">("idle");
  const [counter, setCounter] = useState<number>(Math.round((proposedCents ?? 0) / 100));
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (status !== "requested" && status !== "countered") return null;
  const run = (action: "accept" | "counter" | "reject") =>
    start(async () => {
      const r = await decideProposal({ application_id: applicationId, action, counter_eur: counter, note });
      if (r.ok) {
        setMode("idle");
        router.refresh();
      } else setMsg(r.error ?? "Error");
    });
  if (status === "countered") return <p className="text-xs text-white/50">Esperando respuesta del creador a tu contraoferta.</p>;
  return (
    <div className="space-y-2 text-xs">
      {mode === "idle" && (
        <div className="flex flex-wrap gap-1.5">
          <button className="btn-primary text-xs" disabled={pending} onClick={() => run("accept")}><Icon name="check" size={12} /> Aceptar {formatEur(proposedCents)}</button>
          <button className="btn-secondary text-xs" onClick={() => setMode("counter")}>Contraoferta</button>
          <button className="btn-ghost text-xs text-danger" onClick={() => setMode("reject")}>Rechazar</button>
        </div>
      )}
      {mode === "counter" && (
        <div className="flex flex-wrap items-center gap-2">
          <input type="number" min={1} className="input max-w-24" value={counter} onChange={(e) => setCounter(Number(e.target.value))} />
          <span className="text-white/50">€ por vídeo</span>
          <input className="input max-w-56" placeholder="Nota para el creador (opcional)" value={note} onChange={(e) => setNote(e.target.value)} />
          <button className="btn-primary text-xs" disabled={pending || counter < 1} onClick={() => run("counter")}>Enviar contraoferta</button>
          <button className="btn-ghost text-xs" onClick={() => setMode("idle")}>Cancelar</button>
        </div>
      )}
      {mode === "reject" && (
        <div className="flex flex-wrap items-center gap-2">
          <input className="input max-w-64" placeholder="Motivo (opcional, lo ve el creador)" value={note} onChange={(e) => setNote(e.target.value)} />
          <button className="btn-secondary text-xs text-danger" disabled={pending} onClick={() => run("reject")}>Confirmar rechazo</button>
          <button className="btn-ghost text-xs" onClick={() => setMode("idle")}>Cancelar</button>
        </div>
      )}
      {msg && <p className="text-danger">{msg}</p>}
    </div>
  );
}

/** `priceLabel`: lo que se pagará al aprobar (mismo cálculo que la aprobación). `blocked`: motivo por el que no se puede aprobar. */
export function VideoDecision({ videoId, status, priceLabel, blocked }: { videoId: string; status: string; priceLabel?: string; blocked?: string }) {
  const router = useRouter();
  const [comment, setComment] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  if (status === "approved") return msg ? <p className="text-xs text-ok">{msg.text}</p> : null;
  const run = (st: "approved" | "changes_requested" | "rejected") =>
    start(async () => {
      const r = await reviewVideoOrg({ video_id: videoId, status: st, comment });
      setMsg(r.ok ? { ok: true, text: st === "approved" ? `Aprobado. ${r.info ?? ""}` : "Enviado al creador." } : { ok: false, text: r.error ?? "Error" });
      if (r.ok) router.refresh();
    });
  return (
    <div className="space-y-2 text-xs">
      <input className="input" placeholder="Comentario para el creador (qué cambiar, qué te ha gustado…)" value={comment} onChange={(e) => setComment(e.target.value)} maxLength={1000} />
      <div className="flex flex-wrap gap-1.5">
        <button className="btn-primary text-xs" disabled={pending || !!blocked} title={blocked} onClick={() => run("approved")}><Icon name="check" size={12} /> {priceLabel ? `Aprobar y pagar ${priceLabel}` : "Aprobar vídeo"}</button>
        <button className="btn-secondary text-xs" disabled={pending} onClick={() => run("changes_requested")}>Pedir cambios</button>
        <button className="btn-ghost text-xs text-danger" disabled={pending} onClick={() => run("rejected")}>Rechazar</button>
      </div>
      {blocked && <p className="text-white/50">{blocked}</p>}
      {msg && <p className={msg.ok ? "text-ok" : "text-danger"}>{msg.text}</p>}
    </div>
  );
}

export function OrgFileLink({ path, label }: { path: string; label: string }) {
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  return (
    <span>
      <button className="text-brand hover:underline disabled:opacity-50" disabled={pending} onClick={() => start(async () => { const r = await orgFileUrl(path); if (r.ok && r.url) window.open(r.url, "_blank", "noopener"); else setErr(r.error ?? "Error"); })}>
        {pending ? "Abriendo…" : label}
      </button>
      {err && <span className="ml-1 text-xs text-danger">{err}</span>}
    </span>
  );
}

export function CreatorTools({ applicationId, overdue }: { applicationId: string; overdue: boolean }) {
  const router = useRouter();
  const [mode, setMode] = useState<"idle" | "remove" | "warn">("idle");
  const [reason, setReason] = useState(overdue ? "No ha subido el vídeo en el plazo acordado" : "");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const run = () =>
    start(async () => {
      const r = mode === "remove" ? await removeCreatorOrg({ application_id: applicationId, reason }) : await warnCreatorOrg({ application_id: applicationId, reason });
      if (r.ok) {
        setMsg({ ok: true, text: mode === "remove" ? "Creador dado de baja." : `Aviso enviado${"count" in r && r.count ? ` (lleva ${r.count})` : ""}.` });
        setMode("idle");
        router.refresh();
      } else setMsg({ ok: false, text: r.error ?? "Error" });
    });
  return (
    <div className="text-xs">
      {mode === "idle" ? (
        <div className="flex flex-wrap gap-1.5">
          <button className="btn-ghost text-xs text-warn" onClick={() => setMode("warn")}>⚠ Dar un aviso</button>
          <button className="btn-ghost text-xs text-danger" onClick={() => setMode("remove")}>Dar de baja</button>
          {msg && <span className={msg.ok ? "text-ok" : "text-danger"}>{msg.text}</span>}
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <input className="input max-w-72" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Motivo (lo verá el creador)" />
          <button className={`btn-secondary text-xs ${mode === "remove" ? "text-danger" : "text-warn"}`} disabled={pending || reason.trim().length < 3} onClick={run}>{pending ? "…" : mode === "remove" ? "Confirmar baja" : "Enviar aviso"}</button>
          <button className="btn-ghost text-xs" onClick={() => setMode("idle")}>Cancelar</button>
          {msg && !msg.ok && <span className="text-danger">{msg.text}</span>}
        </div>
      )}
    </div>
  );
}
