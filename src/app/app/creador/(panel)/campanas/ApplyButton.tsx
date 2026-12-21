"use client";
import { useRouter } from "next/navigation";
import { useId, useOptimistic, useState, useTransition } from "react";
import Link from "next/link";
import { Icon } from "@/components/app/icons";
import { clampEur, PriceSlider } from "@/components/app/creator/PriceSlider";
import { FormMessage } from "@/components/app/creator/FormMessage";
import { formatEur, formatMoney, formatNumber } from "@/lib/pricing";
import { applicationStatusOf } from "@/lib/economics";
import { formatDateTimeEs } from "@/lib/dates";
import { platformLabel } from "@/lib/platforms";
import type { Msg } from "@/lib/creator/result";
import { acceptCounter, applyToCampaign } from "./actions";
import { FORMAT_INFO, formatLabel, isFormat, rangeText, type Format } from "@/lib/campaign-formats";
import { MIN_PRICE_CENTS } from "@/lib/cpm-tiers";
import { FormatIcon } from "@/components/app/FormatIcon";
import { useAppFormat } from "./[id]/AppFormat";

export interface ProposalRange {
  minCents: number;
  maxCents: number;
  startCents: number;
  /** El rango sale de las views de su cuenta vinculada (si no, es el rango por defecto). */
  confirmed: boolean;
}

interface Props {
  campaignId: string;
  app: { status: string; proposed_cents: number | null; counter_cents: number | null; agreed_cents: number | null; counter_note: string | null; platform: string; format?: string | null; message?: string | null; creator_fee_pct?: number | null } | null;
  /** Comisión de Ritmya para las propuestas nuevas (las ya hechas conservan la suya, app.creator_fee_pct). */
  feePct?: number;
  canApply: boolean;
  reason?: string;
  /** Redes de la campaña y si el creador tiene cuenta vinculada en cada una. */
  platforms: { value: string; linked: boolean }[];
  /** Rango permitido por red, según las views de su cuenta vinculada y la orientación de la campaña. */
  ranges: Record<string, ProposalRange>;
  /** Estado de la campaña: una propuesta cerrada al terminarla no es un rechazo del artista. */
  campaignStatus?: string;
  /** Campaña con CPM: propone dentro de la banda CPM ±0,20 sobre su mediana de views (ya va en `ranges`); null sin medir. */
  /** Bandas de precio por red con CPM (sin el CPM: el creador no ve euros de la campaña). */
  cpm?: { prices: Record<string, { median: number | null; minCents: number | null; maxCents: number | null; midCents: number | null }> } | null;
  /**
   * Campaña con CPM por formato (13/11/2026): elige el formato (solo los de la campaña) y el máximo del precio sigue al
   * formato elegido. `bands`: por red y formato; null sin su mediana de views medida.
   */
  formats?: { list: Format[]; bands: Record<string, Partial<Record<Format, { minCents: number; maxCents: number; startCents: number; median: number } | null>>> } | null;
}

/**
 * Propuesta de precio en una campaña. Retirar la propuesta o dejar la campaña se hace solo con LeaveButton, que pide
 * confirmación (#121). Aceptar una contraoferta envía el importe que se ve: si cambió, el servidor lo rechaza (#36).
 */
/** «Responde antes del 18/12/2026, 14:05 (quedan 3 h)»: si no responde, sale de la campaña. */
function counterDeadlineText(deadline: string): string {
  const hours = Math.max(0, Math.ceil((new Date(deadline).getTime() - Date.now()) / 3_600_000));
  return `Responde antes del ${formatDateTimeEs(deadline)} (${hours <= 1 ? "queda menos de 1 h" : `quedan ${hours} h`}). Si no, sales de la campaña.`;
}

export function Proposal({ campaignId, app, canApply, reason, platforms, ranges, campaignStatus, cpm = null, feePct = 0, formats = null, variant = "web", startAtSuggested = false, blockBelowRange = true, counterDeadline = null }: Props & { /** UI-2: hora límite de la contraoferta (decided_at + counter_hours). */ counterDeadline?: string | null; /** No bajar del mínimo de su rango (block_below_range, A2 de la auditoría de Joan). */ blockBelowRange?: boolean; /** «app»: tarjeta grande «Tu precio» del diseño de la app (19/11/2026), abierta de entrada. */ variant?: "web" | "app"; /** La barra parte del precio sugerido (`startCents`), como la web antes del rediseño, y no del centro del rango. */ startAtSuggested?: boolean }) {
  const isApp = variant === "app";
  // Lo que le llega al creador de un precio (11/11/2026): menos la comisión de Ritmya.
  // Una propuesta ya hecha conserva su comisión (las anteriores al 11/11 no tienen); una nueva lleva la de Parámetros.
  const fee = app ? Number(app.creator_fee_pct) || 0 : Number(feePct) || 0;
  const net = (cents: number | null | undefined) => (cents == null ? null : Math.round((cents * (100 - fee)) / 100));
  const netNote = (cents: number | null | undefined) => (fee > 0 && cents != null ? ` · recibirás ${formatMoney(net(cents))}` : "");
  const router = useRouter();
  const id = useId();
  const linked = platforms.filter((p) => p.linked);
  const [platform, setPlatform] = useState<string>(app?.platform && ranges[app.platform] ? app.platform : (linked[0]?.value ?? platforms[0]?.value ?? "tiktok"));
  const [ownFormat, setOwnFormat] = useState<Format | null>(() => (formats ? (isFormat(app?.format) && formats.list.includes(app.format) ? app.format : (formats.list.find((f) => formats.bands[platform]?.[f]) ?? formats.list[0] ?? null)) : null));
  // En la ficha de la app el formato se elige con los botones junto al título (AppFormatProvider).
  const shared = useAppFormat();
  const format = isApp && shared && formats ? (shared.format && formats.list.includes(shared.format) ? shared.format : ownFormat) : ownFormat;
  const setFormat = (f: Format) => (isApp && shared ? shared.setFormat(f) : setOwnFormat(f));
  const fBand = formats && format ? (formats.bands[platform]?.[format] ?? null) : null;
  const range = fBand ? { ...fBand, confirmed: true } : (ranges[platform] ?? { minCents: 1000, maxCents: 5000, startCents: 2500, confirmed: false });
  // En la app se parte del centro del rango al euro, el mismo precio que enseña la tarjeta del listado (recommendedCents).
  const startOf = (r: { minCents: number; maxCents: number; startCents: number }) => (isApp && !startAtSuggested ? Math.min(r.maxCents, Math.max(r.minCents, Math.round((r.minCents + r.maxCents) / 200) * 100)) : r.startCents);
  // Deslizable entre el mínimo y el máximo de su tramo de views (19/11/2026), sin pasar del máximo por vídeo ni de lo
  // que queda libre; el servidor lo vuelve a comprobar.
  const minEur = range.minCents / 100;
  const maxEur = Math.max(minEur, range.maxCents / 100);
  const bandOf = (r: { minCents: number; maxCents: number }) => ({ min: r.minCents / 100, max: Math.max(r.minCents, r.maxCents) / 100 });
  const atLeast = (v: number, min: number, max: number = maxEur) => clampEur(v, min, max);
  // En la app, sin propuesta, el precio se ve y se elige directamente (sin el paso «Proponer mi precio»).
  const [open, setOpen] = useState(isApp && !app && canApply && linked.length > 0);
  const [eur, setEur] = useState<number>(startOf(range) / 100);
  // Al cambiar el precio se conserva el mensaje que ya envió (apply_to_campaign lo sustituye por el nuevo).
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  // La propuesta se ve enviada al momento (App4): si el servidor la rechaza, vuelve la barra con el error.
  const [sentCents, setSentCents] = useOptimistic<number | null>(null);
  // Al cambiar de formato con los botones del título, el precio vuelve al centro del rango de ese formato.
  const [lastFormat, setLastFormat] = useState(format);
  if (lastFormat !== format) {
    setLastFormat(format);
    const b = formats && format ? formats.bands[platform]?.[format] : null;
    if (b) setEur(clampEur(startOf(b) / 100, bandOf(b).min, bandOf(b).max));
  }
  // Con CPM, la banda de la red elegida (sin media medida no puede proponer).
  const cpmBand = cpm ? (cpm.prices[platform] ?? null) : null;
  // Por formato: sin su media medida en esta red no tiene banda (la base de datos tampoco la dejaría proponer).
  const cpmMissing = formats ? !fBand : !!cpm && (cpmBand?.minCents == null || cpmBand?.maxCents == null);
  // Por abajo, el mínimo de su rango (A2 de la auditoría de Joan, 06/12/2026; block_below_range en Parámetros). Sin la
  // casilla, desde 1 € como desde el 22/11/2026. Las campañas antiguas sin ningún CPM no tienen rango en la base de datos.
  const floorEur = blockBelowRange && (fBand || (cpmBand?.minCents != null && cpmBand?.maxCents != null)) ? minEur : MIN_PRICE_CENTS / 100;
  const price = atLeast(eur, Math.min(floorEur, minEur));
  const belowRange = price < minEur;

  const openWith = (cents: number | null) => {
    setMsg(null);
    setEur(atLeast((cents ?? startOf(range)) / 100, minEur));
    setOpen(true);
  };
  const submit = () =>
    start(async () => {
      setSentCents(Math.round(price * 100));
      const r = await applyToCampaign({ campaign_id: campaignId, price_eur: price, platform, format });
      if (r.ok) {
        setOpen(false);
        setMsg({ ok: true, text: "Propuesta enviada. Te avisamos por email cuando el artista responda." });
        // En la app, a Mis campañas → Solicitudes (especificación).
        if (isApp) router.push("/app/creador/mis-campanas?apartado=solicitudes");
      } else setMsg({ ok: false, text: r.error ?? "No se ha podido enviar." });
    });

  if (sentCents != null)
    return (
      <p role="status" className={isApp ? "vz-app-card px-5 py-5 text-center text-[15px] font-semibold" : "rounded-xl border border-ok/30 bg-ok/10 px-3 py-2 text-xs font-semibold text-ok"}>
        Propuesta de {formatEur(sentCents)} enviada{netNote(sentCents)}.
      </p>
    );
  if (isApp && app?.status === "accepted")
    return (
      <div className="vz-app-card px-5 py-5 text-center">
        <p className="vz-app-kicker text-ok">Estás dentro</p>
        <p className="mt-2 text-[48px] font-extrabold leading-none tracking-tight tabular-nums">{formatMoney(app.agreed_cents)}</p>
        <p className="mt-2 text-[15px] text-muted">Por vídeo publicado · {platformLabel(app.platform)}{app.format ? ` · ${formatLabel(app.format)}` : ""}{fee > 0 ? ` · recibes ${formatMoney(net(app.agreed_cents))}` : ""}</p>
      </div>
    );
  if (app?.status === "accepted")
    return (
      <div className="rounded-xl border border-ok/30 bg-ok/10 px-3 py-2 text-xs">
        <p className="flex items-center gap-1 font-semibold text-ok"><Icon name="check" size={12} /> Estás dentro con {platformLabel(app.platform)}{app.format ? ` · ${formatLabel(app.format)}` : ""} · {formatMoney(app.agreed_cents)} por vídeo publicado</p>
        {fee > 0 && <p className="mt-0.5 text-[11px] text-subtle">Recibirás {formatMoney(net(app.agreed_cents))} por vídeo</p>}
      </div>
    );
  // El motivo, si el artista o Ritmya lo escribieron, se enseña junto al estado (#149).
  // Cerrada al terminar la campaña: no es un rechazo del artista (misma regla que el listado).
  const closedByCampaign = app?.status === "rejected" && applicationStatusOf(app, campaignStatus).label !== "Rechazado";
  if (app?.status === "rejected" && closedByCampaign)
    return <span className="rounded-full bg-foreground/[0.07] px-3 py-1.5 text-xs font-semibold text-foreground/80">{applicationStatusOf(app, campaignStatus).label}</span>;
  if (app?.status === "rejected")
    return (
      <div className="flex flex-col items-start gap-1 text-xs">
        <span className="rounded-full bg-foreground/[0.07] px-3 py-1.5 font-semibold text-foreground/80">Esta vez no</span>
        {app.counter_note ? <p className="max-w-xs text-subtle">Motivo: {app.counter_note}</p> : null}
      </div>
    );
  if (app?.status === "removed") return null;
  if (isApp && app?.status === "countered" && !open)
    return (
      <div className="vz-app-card space-y-3 px-5 py-5 text-center">
        <p className="vz-app-kicker">Contraoferta</p>
        <p className="text-[48px] font-extrabold leading-none tracking-tight tabular-nums">{formatMoney(app.counter_cents)}</p>
        <p className="text-[15px] text-muted">Tú pediste {formatMoney(app.proposed_cents)}{fee > 0 ? ` · recibes ${formatMoney(net(app.counter_cents))}` : ""}</p>
        {app.counter_note && <p className="text-sm text-foreground/80">«{app.counter_note}»</p>}
        {counterDeadline && <p className="text-sm font-semibold text-warn">{counterDeadlineText(counterDeadline)}</p>}
        <button type="button" className="vz-app-btn w-full" disabled={pending || !canApply} onClick={() => start(async () => { const r = await acceptCounter({ campaign_id: campaignId, expected_cents: app.counter_cents ?? 0 }); if (!r.ok) { setMsg({ ok: false, text: r.error ?? "No se ha podido aceptar." }); router.refresh(); } })}>
          {pending ? "Aceptando…" : `Aceptar ${formatMoney(app.counter_cents)}`}
        </button>
        <p className="text-xs text-muted">Si no te encaja, puedes retirarte de la campaña más abajo.</p>
        {!canApply && reason ? <p className="text-xs text-muted">{reason}</p> : null}
        <FormMessage msg={msg} className="text-sm" />
      </div>
    );
  if (isApp && app?.status === "requested" && !open)
    return (
      <div className="vz-app-card space-y-3 px-5 py-5 text-center">
        <p className="vz-app-kicker vz-app-kicker-muted">Esperando al artista</p>
        <p className="text-[48px] font-extrabold leading-none tracking-tight tabular-nums">{formatMoney(app.proposed_cents)}</p>
        <p className="text-[15px] text-muted">Propuesta enviada · {platformLabel(app.platform)}{app.format ? ` · ${formatLabel(app.format)}` : ""}{fee > 0 ? ` · recibes ${formatMoney(net(app.proposed_cents))}` : ""}</p>
        {canApply && <button type="button" className="vz-app-btn-ghost w-full" onClick={() => openWith(app.proposed_cents)}>Cambiar precio</button>}
        <FormMessage msg={msg} className="text-sm" />
      </div>
    );
  if (app?.status === "countered" && !open)
    return (
      <div className="space-y-2 rounded-xl border border-brand/40 bg-brand/10 px-3 py-2 text-xs">
        <p className="font-semibold text-brand">Contraoferta: {formatMoney(app.counter_cents)} por vídeo{netNote(app.counter_cents)}</p>
        <p className="text-subtle">Tú pediste {formatMoney(app.proposed_cents)}.{app.counter_note ? ` «${app.counter_note}»` : ""}</p>
        {counterDeadline && <p className="font-semibold text-warn">{counterDeadlineText(counterDeadline)}</p>}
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
        <span className="inline-flex items-center gap-1 rounded-full bg-warn/15 px-3 py-1.5 font-semibold text-warn"><Icon name="clock" size={12} /> Propuesta enviada: {app.format ? `${formatLabel(app.format)} · ` : ""}{formatMoney(app.proposed_cents)} ({platformLabel(app.platform)})</span>
        {fee > 0 && <span className="text-[11px] text-subtle">Recibirás {formatMoney(net(app.proposed_cents))}</span>}
        {canApply && <button type="button" className="vz-text-btn text-subtle hover:text-foreground" onClick={() => openWith(app.proposed_cents)}>Cambiar</button>}
        <FormMessage msg={msg} className="text-xs" />
      </div>
    );
  if (!open && isApp)
    return (
      <div className="space-y-2">
        <button type="button" className="vz-app-btn w-full" disabled={!canApply || !linked.length} onClick={() => openWith(null)}>Proponer mi precio</button>
        {!canApply && reason ? (
          <p className="text-center text-sm text-muted">{reason}</p>
        ) : !linked.length ? (
          <p className="text-center text-sm text-muted">Necesitas una cuenta vinculada de {platforms.map((p) => platformLabel(p.value)).join(" o ")}. <Link href="/app/creador/cuentas-vinculadas" className="font-semibold text-brand-ink underline">Vincular</Link></p>
        ) : null}
        <FormMessage msg={msg} className="text-center text-sm" />
      </div>
    );
  if (open && isApp)
    return (
      <div className="w-full space-y-3">
        {platforms.length > 1 && (
          <fieldset>
            <legend className="mb-2 text-sm font-semibold">¿Con qué cuenta participas?</legend>
            <div className="flex flex-wrap gap-2">
              {platforms.map((p) => (
                <button key={p.value} type="button" className="vz-app-chip" data-on={p.value === platform} aria-pressed={p.value === platform} disabled={!p.linked} onClick={() => { setPlatform(p.value); const r = (formats && format ? formats.bands[p.value]?.[format] : null) ?? ranges[p.value]; if (r) setEur(atLeast(startOf(r) / 100, bandOf(r).min, bandOf(r).max)); }}>
                  {platformLabel(p.value)}{p.linked ? "" : " (sin vincular)"}
                </button>
              ))}
            </div>
          </fieldset>
        )}
        {formats && formats.list.length > 1 && !shared && (
          <fieldset>
            <legend className="mb-2 text-sm font-semibold">¿Qué formato harás?</legend>
            <div className="flex flex-wrap gap-2">
              {formats.list.map((f) => {
                const b = formats.bands[platform]?.[f] ?? null;
                return (
                  <button key={f} type="button" className="vz-app-chip" data-on={f === format} aria-pressed={f === format} onClick={() => { setFormat(f); if (b) setEur(atLeast(startOf(b) / 100, bandOf(b).min, bandOf(b).max)); }}>
                    {FORMAT_INFO[f].label}
                  </button>
                );
              })}
            </div>
          </fieldset>
        )}
        {cpmMissing ? (
          <p className="vz-app-card px-5 py-6 text-center text-[15px] text-muted">Tu precio sale de tus views y aún no las tenemos de {platformLabel(platform)}. Revisa tu cuenta en <Link href="/app/creador/cuentas-vinculadas" className="font-semibold text-brand-ink underline">Cuenta de TikTok</Link>.</p>
        ) : (
          <div className="vz-app-card px-5 pb-5 pt-5">
            <p className="text-[15px] font-bold">Tu precio por vídeo</p>
            <p className="mt-2 text-[56px] font-extrabold leading-none tracking-tight tabular-nums" aria-live="polite">{formatEur(price * 100)}</p>
            <p className="mt-2 text-[15px] text-muted">Recibes {formatMoney(net(Math.round(price * 100)))}</p>
            {/* Sin mínimo ni máximo como texto (especificación): la barra va de su rango al máximo de la campaña. */}
            <div className="mt-5" data-no-swipe>
              <PriceSlider id={`${id}-price`} label="Tu precio por vídeo" value={eur} onChange={setEur} min={minEur} max={maxEur} inputMin={floorEur} showRange={false} />
            </div>
          </div>
        )}
        <button type="button" className="vz-app-btn w-full" disabled={pending || cpmMissing || !canApply} onClick={submit}>
          {format && <FormatIcon format={format} size={20} />} {pending ? "Enviando…" : `Participar por ${formatEur(price * 100)}`}
        </button>
        {app && <button type="button" className="vz-app-btn-ghost w-full" disabled={pending} onClick={() => setOpen(false)}>Cancelar</button>}
        <p className="px-1 text-center text-sm text-muted">El artista acepta o te hace una contraoferta.</p>
        {!canApply && reason ? <p className="text-center text-sm text-muted">{reason}</p> : null}
        <FormMessage msg={msg} className="text-center text-sm" />
      </div>
    );
  if (!open)
    return (
      <div className="flex flex-col items-start gap-1">
        <button type="button" className="btn-primary text-xs" disabled={!canApply || !linked.length} onClick={() => openWith(null)}>Proponer mi precio</button>
        {!canApply && reason ? (
          <span className="text-[11px] text-dim">{reason}</span>
        ) : !linked.length ? (
          <span className="text-[11px] text-dim">Necesitas una cuenta vinculada de {platforms.map((p) => platformLabel(p.value)).join(" o ")}. <Link href="/app/creador/cuentas-vinculadas" className="text-brand hover:underline">Vincular</Link></span>
        ) : null}
        <FormMessage msg={msg} className="text-xs" />
      </div>
    );
  return (
    <div className="w-full space-y-3 rounded-xl border border-border bg-background p-4 text-xs">
      {platforms.length > 1 && (
        <fieldset>
          <legend className="mb-1.5 font-semibold">¿Con qué cuenta participas?</legend>
          <div className="flex flex-wrap gap-2">
            {platforms.map((p) => (
              <button key={p.value} type="button" className="vz-chip" data-on={p.value === platform} aria-pressed={p.value === platform} disabled={!p.linked} title={p.linked ? undefined : "Sin cuenta vinculada"} onClick={() => { setPlatform(p.value); const r = (formats && format ? formats.bands[p.value]?.[format] : null) ?? ranges[p.value]; if (r) setEur(atLeast(r.startCents / 100, bandOf(r).min, bandOf(r).max)); }}>
                {platformLabel(p.value)}{p.linked ? "" : " (sin vincular)"}
              </button>
            ))}
          </div>
        </fieldset>
      )}
      {formats && formats.list.length > 0 && (
        <fieldset>
          <legend className="mb-1.5 font-semibold">¿Qué formato harás?</legend>
          <div className="flex flex-wrap gap-2">
            {formats.list.map((f) => {
              const b = formats.bands[platform]?.[f] ?? null;
              return (
                <button key={f} type="button" className="vz-chip" data-on={f === format} aria-pressed={f === format} onClick={() => { setFormat(f); if (b) setEur(atLeast(eur, bandOf(b).min, bandOf(b).max)); }}>
                  {FORMAT_INFO[f].label}{b ? ` · ${rangeText(b.minCents, b.maxCents)}` : ""}
                </button>
              );
            })}
          </div>
        </fieldset>
      )}
      {cpmMissing ? (
        <p className="text-subtle">En esta campaña tu precio sale de tus views y aún no las tenemos de {platformLabel(platform)}: revisa tu cuenta en Cuenta de TikTok.</p>
      ) : (
        <>
          <div className="flex items-baseline justify-between">
            <label htmlFor={`${id}-price`} className="font-semibold">Tu precio por vídeo</label>
            <p className="text-2xl font-semibold text-brand" aria-hidden>{formatEur(price * 100)}</p>
          </div>
          {fee > 0 && <p className="-mt-1 text-right text-[11px] text-subtle">Recibirás {formatMoney(net(Math.round(price * 100)))}</p>}
          <PriceSlider id={`${id}-price`} label="Tu precio por vídeo" value={eur} onChange={setEur} min={minEur} max={maxEur} inputMin={floorEur} showRange={false} />
          <div className="-mt-1 flex justify-between text-[11px] text-dim" aria-hidden>
            <span>{formatEur(range.minCents)}</span>
            <span>Máximo {formatEur(Math.round(maxEur * 100))}</span>
          </div>
          {belowRange && <p className="font-semibold text-warn" role="status">Estás por debajo de tu rango</p>}
          <p className="text-subtle">
            {formats && fBand
              ? `Con una mediana de ${formatNumber(fBand.median)} views, con ${formatLabel(format).toLowerCase()} puedes pedir ${rangeText(range.minCents, Math.round(maxEur * 100))}. Más bajo, más fácil que te acepten. El artista puede aceptar, rechazar o hacerte una contraoferta.`
              : cpm && cpmBand?.median
              ? `Con una mediana de ${formatNumber(cpmBand.median)} views, en esta campaña tu rango empieza en ${formatMoney(range.minCents)} y el artista paga hasta ${formatMoney(Math.round(maxEur * 100))}. Más bajo, más fácil que te acepten. El artista puede aceptar, rechazar o hacerte una contraoferta.`
              : `${range.confirmed ? "Más bajo, más fácil que te acepten; más alto, mejor pagado." : `Aún no tenemos medidas las views de tu cuenta vinculada en esta red: de momento tu rango es ${rangeText(range.minCents, Math.round(maxEur * 100))}.`} El artista puede aceptar o hacerte una contraoferta.`}
          </p>
        </>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-primary text-xs" disabled={pending || cpmMissing} onClick={submit}>{pending ? "Enviando…" : `Enviar propuesta de ${formatEur(price * 100)}`}</button>
        <button type="button" className="btn-ghost text-xs" disabled={pending} onClick={() => setOpen(false)}>Cancelar</button>
      </div>
      <FormMessage msg={msg} className="text-xs" />
    </div>
  );
}
