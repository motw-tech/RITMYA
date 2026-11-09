"use client";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import Link from "next/link";
import { Icon } from "@/components/app/icons";
import { PriceSlider, clampEur } from "@/components/app/creator/PriceSlider";
import { FormMessage } from "@/components/app/creator/FormMessage";
import { formatEur, formatMoney, formatNumber } from "@/lib/pricing";
import { applicationStatusOf } from "@/lib/economics";
import { platformLabel } from "@/lib/platforms";
import type { Msg } from "@/lib/creator/result";
import { acceptCounter, applyToCampaign } from "./actions";

/** «5 €» o «4,50 €» por cada 1.000 views. */
const formatCpm = (eur: number) => new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR", minimumFractionDigits: eur % 1 ? 2 : 0, maximumFractionDigits: 2 }).format(eur);

export interface ProposalRange {
  minCents: number;
  maxCents: number;
  startCents: number;
  /** El rango sale de las views de su cuenta vinculada (si no, es el rango por defecto). */
  confirmed: boolean;
}

interface Props {
  campaignId: string;
  app: { status: string; proposed_cents: number | null; counter_cents: number | null; agreed_cents: number | null; counter_note: string | null; platform: string; message?: string | null } | null;
  canApply: boolean;
  reason?: string;
  /** Redes de la campaña y si el creador tiene cuenta vinculada en cada una. */
  platforms: { value: string; linked: boolean }[];
  /** Rango permitido por red, según las views de su cuenta vinculada y la orientación de la campaña. */
  ranges: Record<string, ProposalRange>;
  /** Estado de la campaña: una propuesta cerrada al terminarla no es un rechazo del artista. */
  campaignStatus?: string;
  /** Campaña con CPM: el precio no se propone; sale de su media de views en cada red (null si no la tiene medida). */
  cpm?: { cpmEur: number; prices: Record<string, { median: number | null; cents: number | null }> } | null;
}

/**
 * Propuesta de precio en una campaña. Retirar la propuesta o dejar la campaña se hace solo con LeaveButton, que pide
 * confirmación (#121). Aceptar una contraoferta envía el importe que se ve: si cambió, el servidor lo rechaza (#36).
 */
export function Proposal({ campaignId, app, canApply, reason, platforms, ranges, campaignStatus, cpm = null }: Props) {
  const router = useRouter();
  const id = useId();
  const linked = platforms.filter((p) => p.linked);
  const [platform, setPlatform] = useState<string>(app?.platform && ranges[app.platform] ? app.platform : (linked[0]?.value ?? platforms[0]?.value ?? "tiktok"));
  const range = ranges[platform] ?? { minCents: 1000, maxCents: 5000, startCents: 2500, confirmed: false };
  const minEur = range.minCents / 100;
  const maxEur = range.maxCents / 100;
  const [open, setOpen] = useState(false);
  const [eur, setEur] = useState<number>(range.startCents / 100);
  // Al cambiar el precio se conserva el mensaje que ya envió (apply_to_campaign lo sustituye por el nuevo).
  const [message, setMessage] = useState(app?.message ?? "");
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  // Con CPM, el precio de la red elegida (euros enteros: el redondeo de Parámetros es de 1 € o más).
  const cpmPrice = cpm ? (cpm.prices[platform] ?? { median: null, cents: null }) : null;
  const price = cpmPrice ? Math.round((cpmPrice.cents ?? 0) / 100) : clampEur(eur, minEur, maxEur);

  const openWith = (cents: number | null) => {
    setMsg(null);
    setEur(clampEur((cents ?? range.startCents) / 100, minEur, maxEur));
    setOpen(true);
  };
  const submit = () =>
    start(async () => {
      const r = await applyToCampaign({ campaign_id: campaignId, price_eur: price, message, platform });
      if (r.ok) {
        setOpen(false);
        setMsg({ ok: true, text: "Propuesta enviada. Te avisamos por email cuando el artista responda." });
      } else setMsg({ ok: false, text: r.error ?? "No se ha podido enviar." });
    });

  if (app?.status === "accepted")
    return (
      <div className="rounded-xl border border-ok/30 bg-ok/10 px-3 py-2 text-xs">
        <p className="flex items-center gap-1 font-semibold text-ok"><Icon name="check" size={12} /> Estás dentro con {platformLabel(app.platform)} · cobras {formatMoney(app.agreed_cents)} por vídeo publicado</p>
      </div>
    );
  // El motivo, si el artista o Ritmya lo escribieron, se enseña junto al estado (#149).
  // Cerrada al terminar la campaña: no es un rechazo del artista (misma regla que el listado).
  const closedByCampaign = app?.status === "rejected" && applicationStatusOf(app, campaignStatus).label !== "Rechazado";
  if (app?.status === "rejected" && closedByCampaign)
    return <span className="rounded-full bg-white/10 px-3 py-1.5 text-xs font-semibold text-white/70">{applicationStatusOf(app, campaignStatus).label}</span>;
  if (app?.status === "rejected")
    return (
      <div className="flex flex-col items-start gap-1 text-xs">
        <span className="rounded-full bg-white/10 px-3 py-1.5 font-semibold text-white/70">Esta vez no</span>
        {app.counter_note ? <p className="max-w-xs text-subtle">Motivo: {app.counter_note}</p> : null}
      </div>
    );
  if (app?.status === "removed") return null;
  if (app?.status === "countered" && !open)
    return (
      <div className="space-y-2 rounded-xl border border-brand/40 bg-brand/10 px-3 py-2 text-xs">
        <p className="font-semibold text-brand">Contraoferta: {formatMoney(app.counter_cents)} por vídeo</p>
        <p className="text-subtle">Tú pediste {formatMoney(app.proposed_cents)}.{app.counter_note ? ` «${app.counter_note}»` : ""}</p>
        <div className="flex flex-wrap gap-1.5">
          <button type="button" className="btn-primary text-xs" disabled={pending || !canApply} title={canApply ? undefined : reason} onClick={() => start(async () => { const r = await acceptCounter({ campaign_id: campaignId, expected_cents: app.counter_cents ?? 0 }); if (!r.ok) { setMsg({ ok: false, text: r.error ?? "No se ha podido aceptar." }); router.refresh(); } })}>
            {pending ? "Aceptando…" : `Aceptar ${formatMoney(app.counter_cents)}`}
          </button>
        </div>
        {/* Solo contraoferta el artista (reunión del 07/11/2026): el creador la acepta o se retira de la campaña. */}
        <p className="text-[11px] text-subtle">Si no te encaja, puedes retirarte de la campaña.</p>
        {!canApply && reason ? <p className="text-[11px] text-dim">{reason}</p> : null}
        <FormMessage msg={msg} className="text-xs" />
      </div>
    );
  if (app?.status === "requested" && !open)
    return (
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="inline-flex items-center gap-1 rounded-full bg-warn/15 px-3 py-1.5 font-semibold text-warn"><Icon name="clock" size={12} /> Propuesta enviada: {formatMoney(app.proposed_cents)} ({platformLabel(app.platform)})</span>
        {canApply && (!cpm || platforms.length > 1) && <button type="button" className="vz-text-btn text-subtle hover:text-white" onClick={() => openWith(app.proposed_cents)}>{cpm ? "Cambiar de red" : "Cambiar"}</button>}
        <FormMessage msg={msg} className="text-xs" />
      </div>
    );
  if (!open)
    return (
      <div className="flex flex-col items-start gap-1">
        <button type="button" className="btn-primary text-xs" disabled={!canApply || !linked.length} onClick={() => openWith(null)}>{cpm ? "Apuntarme" : "Proponer mi precio"}</button>
        {!canApply && reason ? (
          <span className="text-[11px] text-dim">{reason}</span>
        ) : !linked.length ? (
          <span className="text-[11px] text-dim">Necesitas una cuenta vinculada de {platforms.map((p) => platformLabel(p.value)).join(" o ")}. <Link href="/app/creador/cuentas-vinculadas" className="text-brand hover:underline">Vincular</Link></span>
        ) : null}
        <FormMessage msg={msg} className="text-xs" />
      </div>
    );
  return (
    <div className="w-full space-y-3 rounded-xl border border-white/15 bg-black/30 p-4 text-xs">
      {platforms.length > 1 && (
        <fieldset>
          <legend className="mb-1.5 font-semibold">¿Con qué cuenta participas?</legend>
          <div className="flex flex-wrap gap-2">
            {platforms.map((p) => (
              <button key={p.value} type="button" className="vz-chip" data-on={p.value === platform} aria-pressed={p.value === platform} disabled={!p.linked} title={p.linked ? undefined : "Sin cuenta vinculada"} onClick={() => { setPlatform(p.value); const r = ranges[p.value]; if (r) setEur(clampEur(r.startCents / 100, r.minCents / 100, r.maxCents / 100)); }}>
                {platformLabel(p.value)}{p.linked ? "" : " (sin vincular)"}
              </button>
            ))}
          </div>
        </fieldset>
      )}
      {cpm && cpmPrice ? (
        <>
          <div className="flex items-baseline justify-between">
            <p className="font-semibold">Tu precio por vídeo</p>
            <p className="font-display text-2xl font-extrabold text-brand">{cpmPrice.cents ? formatMoney(cpmPrice.cents) : "—"}</p>
          </div>
          <p className="text-subtle">
            {cpmPrice.cents && cpmPrice.median
              ? `Esta campaña paga ${formatCpm(cpm.cpmEur)} por cada 1.000 views: con tu media de ${formatNumber(cpmPrice.median)} views en ${platformLabel(platform)} cobras ${formatMoney(cpmPrice.cents)} por vídeo publicado (con el redondeo y los mínimos y máximos de la plataforma). El precio no se negocia: el artista acepta o rechaza.`
              : `Esta campaña paga por CPM y aún no tenemos medida tu media de views en ${platformLabel(platform)}: revisa tu cuenta en Cuentas vinculadas.`}
          </p>
        </>
      ) : (
        <>
          <div className="flex items-baseline justify-between">
            <label htmlFor={`${id}-price`} className="font-semibold">Tu precio por vídeo</label>
            <p className="font-display text-2xl font-extrabold text-brand" aria-hidden>{formatEur(price * 100)}</p>
          </div>
          <PriceSlider id={`${id}-price`} label="Tu precio por vídeo" value={eur} onChange={setEur} min={minEur} max={maxEur} step={maxEur - minEur > 200 ? 5 : 1} hint={range.confirmed ? "Según tus views" : "Rango por defecto"} />
          <p className="text-subtle">
            {range.confirmed ? "Más bajo, más fácil que te acepten; más alto, mejor pagado." : "Aún no tenemos medidas las views de tu cuenta vinculada en esta red: de momento propones dentro del rango por defecto."} El artista puede aceptar o hacerte una contraoferta.
          </p>
        </>
      )}
      <div>
        <label className="label" htmlFor={`${id}-msg`}>Mensaje para el artista (opcional)</label>
        <textarea id={`${id}-msg`} className="input text-xs" rows={2} placeholder="Por qué encajas, qué idea tienes…" value={message} onChange={(e) => setMessage(e.target.value)} maxLength={500} />
      </div>
      <div className="flex gap-2">
        <button type="button" className="btn-primary text-xs" disabled={pending || (!!cpmPrice && !cpmPrice.cents)} onClick={submit}>{pending ? "Enviando…" : `${cpm ? "Apuntarme a" : "Enviar propuesta de"} ${formatEur(price * 100)}`}</button>
        <button type="button" className="btn-ghost text-xs" disabled={pending} onClick={() => setOpen(false)}>Cancelar</button>
      </div>
      <FormMessage msg={msg} className="text-xs" />
    </div>
  );
}
