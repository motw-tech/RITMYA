"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Icon } from "@/components/app/icons";
import { formatEur } from "@/lib/pricing";
import { acceptCounter, applyToCampaign, withdrawApplication } from "../actions";

interface Props {
  campaignId: string;
  app: { status: string; proposed_cents: number | null; counter_cents: number | null; agreed_cents: number | null; counter_note: string | null } | null;
  canApply: boolean;
  reason?: string;
  /** Rango permitido para este creador según sus views (y la orientación de la campaña). */
  minCents: number;
  maxCents: number;
  suggestedCents: number;
}

export function Proposal({ campaignId, app, canApply, reason, minCents, maxCents, suggestedCents }: Props) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const step = maxCents - minCents > 20000 ? 500 : 100;
  const clamp = (c: number) => Math.min(maxCents, Math.max(minCents, Math.round(c / step) * step));
  const [cents, setCents] = useState<number>(clamp(suggestedCents));
  const [message, setMessage] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const pct = maxCents > minCents ? ((cents - minCents) / (maxCents - minCents)) * 100 : 100;

  const submit = () =>
    start(async () => {
      const r = await applyToCampaign({ campaign_id: campaignId, price_eur: cents / 100, message });
      if (r.ok) {
        setOpen(false);
        router.refresh();
      } else setMsg(r.error ?? "Error");
    });

  if (app?.status === "accepted")
    return (
      <div className="rounded-xl border border-ok/30 bg-ok/10 px-3 py-2 text-xs">
        <p className="flex items-center gap-1 font-semibold text-ok"><Icon name="check" size={12} /> Estás dentro · cobras {formatEur(app.agreed_cents)} por vídeo aprobado</p>
      </div>
    );
  if (app?.status === "rejected") return <span className="rounded-full bg-white/10 px-3 py-1.5 text-xs font-semibold text-white/60">Esta vez no</span>;
  if (app?.status === "removed") return null;
  if (app?.status === "countered" && !open)
    return (
      <div className="space-y-2 rounded-xl border border-brand/40 bg-brand/10 px-3 py-2 text-xs">
        <p className="font-semibold text-brand">Contraoferta: {formatEur(app.counter_cents)} por vídeo</p>
        <p className="text-white/60">Tú pediste {formatEur(app.proposed_cents)}.{app.counter_note ? ` «${app.counter_note}»` : ""}</p>
        <div className="flex flex-wrap gap-1.5">
          <button className="btn-primary text-xs" disabled={pending} onClick={() => start(async () => { const r = await acceptCounter({ campaign_id: campaignId }); if (r.ok) router.refresh(); else setMsg(r.error ?? "Error"); })}>Aceptar {formatEur(app.counter_cents)}</button>
          <button className="btn-secondary text-xs" onClick={() => { setCents(clamp(app.counter_cents ?? suggestedCents)); setOpen(true); }}>Otra propuesta</button>
          <button className="text-white/40 hover:text-danger" disabled={pending} onClick={() => start(async () => { const r = await withdrawApplication({ campaign_id: campaignId }); if (r.ok) router.refresh(); })}>Retirarme</button>
        </div>
        {msg && <p className="text-danger">{msg}</p>}
      </div>
    );
  if (app?.status === "requested" && !open)
    return (
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="inline-flex items-center gap-1 rounded-full bg-warn/15 px-3 py-1.5 font-semibold text-warn"><Icon name="clock" size={12} /> Propuesta enviada: {formatEur(app.proposed_cents)}</span>
        <button className="text-white/40 hover:text-white" onClick={() => { setCents(clamp(app.proposed_cents ?? suggestedCents)); setOpen(true); }}>Cambiar</button>
        <button className="text-white/40 hover:text-danger" disabled={pending} onClick={() => start(async () => { const r = await withdrawApplication({ campaign_id: campaignId }); if (r.ok) router.refresh(); else setMsg(r.error ?? "Error"); })}>Retirarme</button>
        {msg && <span className="text-danger">{msg}</span>}
      </div>
    );
  if (!open)
    return (
      <div className="flex flex-col items-end gap-1">
        <button className="btn-primary text-xs" disabled={!canApply} title={reason} onClick={() => setOpen(true)}>Proponer mi precio</button>
        {!canApply && reason && <span className="text-[11px] text-white/45">{reason}</span>}
      </div>
    );
  return (
    <div className="w-full space-y-3 rounded-xl border border-white/15 bg-black/30 p-4 text-xs">
      <div className="flex items-baseline justify-between">
        <p className="font-semibold">Tu precio por vídeo</p>
        <p className="font-display text-2xl font-extrabold text-brand">{formatEur(cents)}</p>
      </div>
      <input type="range" className="vz-range w-full" min={minCents} max={maxCents} step={step} value={cents} onChange={(e) => setCents(Number(e.target.value))} style={{ "--pct": `${pct}%` } as React.CSSProperties} />
      <div className="flex justify-between text-[11px] text-white/45">
        <span>{formatEur(minCents)}</span>
        <span>Según tus views</span>
        <span>{formatEur(maxCents)}</span>
      </div>
      <p className="text-white/50">Más bajo, más fácil que te acepten; más alto, mejor pagado. El artista puede aceptar o hacerte una contraoferta.</p>
      <input className="input text-xs" placeholder="Mensaje (opcional): por qué encajas, qué idea tienes…" value={message} onChange={(e) => setMessage(e.target.value)} maxLength={500} />
      <div className="flex gap-2">
        <button className="btn-primary text-xs" disabled={pending} onClick={submit}>{pending ? "Enviando…" : `Enviar propuesta de ${formatEur(cents)}`}</button>
        <button className="btn-ghost text-xs" onClick={() => setOpen(false)}>Cancelar</button>
      </div>
      {msg && <p className="text-danger">{msg}</p>}
    </div>
  );
}
