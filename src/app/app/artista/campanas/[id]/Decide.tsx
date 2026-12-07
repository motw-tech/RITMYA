"use client";
import { useRef, useState, useTransition } from "react";
import { Icon } from "@/components/app/icons";
import { CAMPAIGN_LIMITS } from "@/lib/campaign-form";
import { canCancelCampaign, canPause, canResume } from "@/lib/campaign-rules";
import { formatMoney, formatNumber } from "@/lib/pricing";
import { addDaysYmd, formatDateEs } from "@/lib/dates";
import type { CampaignStatus } from "@/lib/database.types";
import { canFinishCampaign, FINISH_EFFECT_ORG } from "@/lib/campaign-transitions";
import { cancelBudgetRequestOrg, cancelCampaignOrg, decideCampaign, extendBudgetOrg, finishCampaignOrg, pauseCampaignOrg, reduceBudgetOrg, type Result } from "../../actions";
import { wholeEurInput } from "@/lib/money-input";
import { READ_ONLY_HINT, ResultMsg, usePanel } from "../../PanelContext";
import { BottomSheet } from "@/components/app/creator/BottomSheet";

type Msg = { ok: boolean; text: string } | null;

function useAction() {
  const { flash } = usePanel();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<Msg>(null);
  const run = (fn: () => Promise<Result>, done?: () => void) =>
    start(async () => {
      const r = await fn();
      if (r.ok) {
        setMsg(null);
        flash({ ok: true, text: r.info ?? "Hecho." });
        done?.();
      } else setMsg({ ok: false, text: r.error ?? "Error" });
    });
  return { pending, msg, run };
}

/**
 * «Tu decisión sobre la campaña»: aprobar la que prepara Ritmya (#46), comentarios que llegan a
 * Ritmya (#150), pausar/reanudar (#145) y cancelar con motivo e impacto (#47).
 */
export function Decide({ campaignId, status, pausedBy, note, isOwner, hasBudget = false, hasServices = false, pendingVideos, impact }: { campaignId: string; status: CampaignStatus; pausedBy: string | null; note: string; isOwner: boolean; hasBudget?: boolean; hasServices?: boolean; pendingVideos: number; impact: { proposals: number; creators: number } }) {
  const { readOnly } = usePanel();
  const [text, setText] = useState(note);
  const [arm, setArm] = useState<"cancel" | "finish" | null>(null);
  const [reason, setReason] = useState("");
  const { pending, msg, run } = useAction();
  const closed = status === "finished" || status === "cancelled";
  const pauseNo = canPause(status);
  const resumeNo = canResume(status, pausedBy);
  const cancelNo = canCancelCampaign(status, pendingVideos);
  const finishNo = canFinishCampaign(status);
  if (readOnly) {
    return (
      <div className="space-y-2 text-sm">
        <p className="whitespace-pre-wrap text-foreground/80">{note || "Sin comentarios para Ritmya."}</p>
        <p className="text-xs text-muted">{READ_ONLY_HINT}: no se puede cambiar nada.</p>
      </div>
    );
  }
  return (
    <div className="space-y-3">
      <div>
        <label className="label" htmlFor="org-note">Detalles o comentarios para Ritmya</label>
        <textarea id="org-note" className="input min-h-24" value={text} maxLength={CAMPAIGN_LIMITS.note} onChange={(e) => setText(e.target.value)} placeholder="Ej.: usar el estribillo a partir del segundo 32, evitar vídeos de humor negro, etiquetar @artista…" disabled={closed} aria-describedby="org-note-help" />
        <p id="org-note-help" className="help">{formatNumber(text.length)} / {formatNumber(CAMPAIGN_LIMITS.note)} · Al guardar, se lo enviamos a Ritmya.</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {status === "pending_approval" && (hasBudget || hasServices) && !isOwner && <p className="text-xs text-muted">{hasBudget ? "Esta campaña tiene presupuesto y aprobarla reserva saldo" : "Aprobar esta campaña cobra a vuestro saldo los servicios de Ritmya"}: la aprueba el responsable de la organización.</p>}
        {status === "pending_approval" && (hasBudget || hasServices ? isOwner : true) && (
          <button type="button" className="btn-primary min-h-11" disabled={pending} aria-busy={pending} onClick={() => run(() => decideCampaign({ campaign_id: campaignId, decision: "approve", note: text }))}>
            <Icon name="check" size={16} /> {pending ? "Aprobando…" : "Aprobar campaña"}
          </button>
        )}
        {!closed && (
          <button type="button" className="btn-secondary min-h-11 text-sm" disabled={pending || text.trim() === note.trim()} onClick={() => run(() => decideCampaign({ campaign_id: campaignId, decision: "note", note: text }))}>Guardar comentario</button>
        )}
        {!pauseNo && (
          <button type="button" className="btn-ghost min-h-11 text-sm" disabled={pending} onClick={() => run(() => pauseCampaignOrg({ campaign_id: campaignId, pause: true }))}><Icon name="clock" size={14} /> Pausar</button>
        )}
        {status === "paused" && (
          resumeNo ? <p className="text-xs text-muted">{resumeNo}</p> : <button type="button" className="btn-secondary min-h-11 text-sm" disabled={pending} onClick={() => run(() => pauseCampaignOrg({ campaign_id: campaignId, pause: false }))}>Reanudar</button>
        )}
        {!finishNo && isOwner && !arm && <button type="button" className="btn-ghost min-h-11 text-sm" disabled={pending} onClick={() => setArm("finish")}>Terminar campaña</button>}
        {!closed && isOwner && !arm && <button type="button" className="btn-ghost min-h-11 text-sm text-danger" disabled={pending} onClick={() => setArm("cancel")}>Cancelar campaña</button>}
      </div>
      {!pauseNo && <p className="text-xs text-muted">En pausa no entran creadores, no se suben vídeos ni se aprueban. Avisamos a los creadores dentro.</p>}
      {arm === "finish" && (
        <div role="group" aria-label="Confirmación" className="space-y-2 rounded-xl border border-border bg-foreground/[0.03] p-3 text-xs" onKeyDown={(e) => e.key === "Escape" && setArm(null)}>
          <p className="text-foreground/80">¿Terminar la campaña ahora, antes de su fecha de fin? {FINISH_EFFECT_ORG}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-secondary min-h-11 text-xs" disabled={pending} aria-busy={pending} autoFocus onClick={() => run(() => finishCampaignOrg({ campaign_id: campaignId }), () => setArm(null))}>{pending ? "Terminando…" : "Sí, terminar la campaña"}</button>
            <button type="button" className="btn-ghost min-h-11 text-xs" onClick={() => setArm(null)}>No</button>
          </div>
        </div>
      )}
      {arm === "cancel" && (
        <form className="space-y-2 rounded-xl border border-danger/40 bg-danger/10 p-3 text-xs" onSubmit={(e) => { e.preventDefault(); run(() => cancelCampaignOrg({ campaign_id: campaignId, reason }), () => setArm(null)); }} onKeyDown={(e) => e.key === "Escape" && setArm(null)}>
          {cancelNo ? (
            <p role="alert" className="text-warn">{cancelNo}</p>
          ) : (
            <>
              <p className="text-foreground/80">
                Al cancelar se cierran <strong className="text-foreground">{impact.proposals}</strong> propuesta{impact.proposals === 1 ? "" : "s"} abierta{impact.proposals === 1 ? "" : "s"} y salen <strong className="text-foreground">{impact.creators}</strong> creador{impact.creators === 1 ? "" : "es"} que están dentro; cada uno recibe un email con el motivo. Los vídeos ya aprobados se mantienen y se pagan lo acordado. No se puede deshacer.
              </p>
              <label htmlFor="cancel-reason" className="label">Motivo (lo verán los creadores)</label>
              <textarea id="cancel-reason" className="input min-h-16" value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} autoFocus />
            </>
          )}
          <div className="flex flex-wrap gap-2">
            {!cancelNo && <button className="btn-secondary min-h-11 text-xs text-danger" disabled={pending || reason.trim().length < 5} aria-busy={pending}>{pending ? "Cancelando…" : "Sí, cancelar la campaña"}</button>}
            <button type="button" className="btn-ghost min-h-11 text-xs" onClick={() => setArm(null)}>No</button>
          </div>
        </form>
      )}
      <ResultMsg msg={msg} />
    </div>
  );
}

/** Bajar o mover presupuesto (A10c): datos para la segunda opción de «Ampliar presupuesto». null = no se ofrece. */
export type ReduceOption = { budgetGrossCents: number; maxCents: number; targets: { id: string; name: string; macro: boolean }[] } | null;

/** Subir · Bajar o mover, dentro de la misma hoja de «Ampliar presupuesto» (A10c de la auditoría de Joan). */
function ModeSwitch({ mode, setMode, app }: { mode: "up" | "down"; setMode: (m: "up" | "down") => void; app?: boolean }) {
  const opts = [{ k: "up", t: "Subir" }, { k: "down", t: "Bajar o mover" }] as const;
  return (
    <div className={app ? "grid grid-cols-2 gap-2" : "flex w-full gap-2"} role="group" aria-label="Qué hacer con el presupuesto">
      {opts.map((o) => (
        <button key={o.k} type="button" aria-pressed={mode === o.k} onClick={() => setMode(o.k)} className={app ? `min-h-11 rounded-[14px] border text-[15px] font-bold ${mode === o.k ? "border-navy bg-navy text-cream" : "border-border bg-surface"}` : `min-h-11 rounded-full border px-3 text-xs font-semibold ${mode === o.k ? "border-navy bg-navy text-cream" : "border-border bg-surface"}`}>
          {o.t}
        </button>
      ))}
    </div>
  );
}

/**
 * «Ampliar presupuesto» (#48): con saldo libre (más el crédito permitido) se aplica al momento; si no, queda pendiente del
 * próximo ingreso. Con `reduce`, la misma hoja ofrece también bajar el presupuesto o pasarlo a otra campaña (A10c).
 */
export function ExtendBudget({ campaignId, freeOrgCents, creditCents = 0, pendingRequest, reduce = null }: { campaignId: string; freeOrgCents: number; creditCents?: number; pendingRequest: { id: string; amount_cents: number; created_at: string } | null; reduce?: ReduceOption }) {
  const { readOnly } = usePanel();
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"up" | "down">("up");
  const [eur, setEur] = useState("");
  const { pending, msg, run } = useAction();
  // Mismo request_id en cada envío de esta ampliación (doble clic, reintento) hasta que se guarda: no se amplía dos veces.
  const requestId = useRef<string | null>(null);
  if (readOnly) return null;
  if (pendingRequest) {
    return (
      <div id="ampliar-bolsa" className="flex flex-wrap items-center gap-2 text-xs">
        <span className="rounded-full bg-warn/15 px-2.5 py-1 font-semibold text-warn">Ampliación de {formatMoney(pendingRequest.amount_cents)} pendiente de ingreso</span>
        <button type="button" className="btn-ghost min-h-11 text-xs" disabled={pending} onClick={() => run(() => cancelBudgetRequestOrg(pendingRequest.id))}>Anular</button>
        <ResultMsg msg={msg} />
      </div>
    );
  }
  const { cents, problem } = wholeEurInput(eur);
  const room = freeOrgCents + creditCents;
  const closeAll = () => { setMode("up"); setOpen(false); };
  if (!open) return <button id="ampliar-bolsa" type="button" className="vz-app-btn vz-app-btn-sm !min-h-11 !px-4 !text-sm" onClick={() => setOpen(true)}><Icon name="money" size={14} /> Ampliar presupuesto</button>;
  if (reduce && mode === "down") {
    return (
      <div id="ampliar-bolsa" className="flex w-full flex-wrap items-center gap-2 text-xs">
        <ModeSwitch mode={mode} setMode={setMode} />
        <ReduceBudgetForm campaignId={campaignId} {...reduce} onDone={closeAll} onCancel={closeAll} />
      </div>
    );
  }
  return (
    <form id="ampliar-bolsa" className="flex w-full flex-wrap items-center gap-2 text-xs" onSubmit={(e) => { e.preventDefault(); if (cents) { requestId.current ??= globalThis.crypto?.randomUUID?.() ?? null; const rid = requestId.current ?? undefined; run(() => extendBudgetOrg({ campaign_id: campaignId, amount_eur: cents / 100, request_id: rid }), () => { requestId.current = null; setEur(""); setOpen(false); }); } }} onKeyDown={(e) => e.key === "Escape" && setOpen(false)}>
      {reduce && <ModeSwitch mode={mode} setMode={setMode} />}
      <label htmlFor="extend-eur" className="sr-only">Euros que añadir al presupuesto</label>
      <input id="extend-eur" type="text" inputMode="decimal" autoComplete="off" className="input max-w-32" value={eur} onChange={(e) => setEur(e.target.value)} placeholder="€" autoFocus aria-invalid={!!problem || undefined} aria-describedby="extend-help" />
      <button className="btn-primary min-h-11 text-xs" disabled={pending || !cents} aria-busy={pending}>{pending ? "Guardando…" : cents && cents > room ? "Pedir ampliación" : "Ampliar"}</button>
      <button type="button" className="btn-ghost min-h-11 text-xs" onClick={() => setOpen(false)}>Cancelar</button>
      <p id="extend-help" className={`w-full ${problem ? "text-warn" : "text-muted"}`}>
        {problem ? `${problem} ` : null}
        {/* Margen real (saldo libre + crédito): con el saldo libre en negativo, el crédito ya está en parte usado. */}
        Puedes ampliar al momento hasta {formatMoney(Math.max(room, 0))}{creditCents > 0 ? ` (saldo libre de la organización más ${formatMoney(creditCents)} de crédito permitido)` : " (saldo libre de la organización)"}.{cents > room ? " No llega: la ampliación quedará pendiente y se aplicará sola cuando registremos tu ingreso." : cents ? " Se aplica al momento." : ""}
      </p>
      <ResultMsg msg={msg} className="w-full" />
    </form>
  );
}

/** Importes fijos de «Ampliar» en la app (especificación de RITMYA, Campaña). */
const APP_EXTEND_EUR = [250, 500, 1000, 2000];
/** Alargar la fecha al ampliar (especificación de RITMYA): igual, +7 o +14 días. */
const APP_EXTEND_DAYS = [0, 7, 14] as const;

/**
 * «Ampliar» en la app: botón que abre una hoja con +250 / +500 / +1.000 / +2.000 € u otra cantidad. Misma acción y misma
 * regla que ExtendBudget (con saldo libre más crédito, al momento; si no, queda pendiente del próximo ingreso). Con
 * `reduce`, la misma hoja ofrece «Bajar o mover» (A10c).
 * `initialOpen`: abierta al entrar (el «Ampliar» de Mis campañas enlaza con ?ampliar=1).
 */
export function AppExtendBudget({ campaignId, freeOrgCents, creditCents = 0, pendingRequest, initialOpen = false, endDate = null, maxEndDate = null, reduce = null }: { campaignId: string; freeOrgCents: number; creditCents?: number; pendingRequest: { id: string; amount_cents: number; created_at: string; extend_days?: number } | null; initialOpen?: boolean; endDate?: string | null; /** Último fin posible (una campaña dura como mucho un mes): solo se ofrecen los días que caben. null = sin límite. */ maxEndDate?: string | null; reduce?: ReduceOption }) {
  const { readOnly } = usePanel();
  const [eur, setEur] = useState("");
  const [days, setDays] = useState<(typeof APP_EXTEND_DAYS)[number]>(0);
  const [mode, setMode] = useState<"up" | "down">("up");
  const { pending, msg, run } = useAction();
  const requestId = useRef<string | null>(null);
  if (readOnly) return <span />;
  const { cents, problem } = wholeEurInput(eur);
  const room = freeOrgCents + creditCents;
  // Una campaña dura como mucho un mes (A6 de la auditoría de Joan): solo los días que no pasan de ahí.
  const dayOptions = APP_EXTEND_DAYS.filter((d) => !d || !endDate || !maxEndDate || addDaysYmd(endDate, d) <= maxEndDate);
  return (
    <BottomSheet
      label="Ampliar presupuesto"
      initialOpen={initialOpen}
      trigger={({ open, expanded }) => (
        <button id="ampliar-bolsa" type="button" onClick={open} aria-expanded={expanded} aria-haspopup="dialog" className="vz-app-btn-ghost w-full">
          <Icon name="banknote" size={18} /> {pendingRequest ? "Ampliación pendiente" : "Ampliar"}
        </button>
      )}
    >
      {(close) =>
        pendingRequest ? (
          <div className="space-y-4">
            <h2 className="vz-app-h2">Ampliación pendiente</h2>
            <p className="text-[15px]">Has pedido ampliar <strong>{formatMoney(pendingRequest.amount_cents)}</strong>{pendingRequest.extend_days ? <> y alargar la campaña <strong>{pendingRequest.extend_days} días</strong></> : null}. Se aplica sola cuando registremos tu ingreso.</p>
            <button type="button" className="vz-app-btn-ghost w-full" disabled={pending} aria-busy={pending} onClick={() => run(() => cancelBudgetRequestOrg(pendingRequest.id), close)}>Anular la ampliación</button>
            <ResultMsg msg={msg} />
          </div>
        ) : reduce && mode === "down" ? (
          <div className="space-y-4">
            <h2 className="vz-app-h2">Ampliar presupuesto</h2>
            <ModeSwitch mode={mode} setMode={setMode} app />
            <ReduceBudgetForm app campaignId={campaignId} {...reduce} onDone={() => { setMode("up"); close(); }} />
          </div>
        ) : (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (!cents) return;
              requestId.current ??= globalThis.crypto?.randomUUID?.() ?? null;
              run(() => extendBudgetOrg({ campaign_id: campaignId, amount_eur: cents / 100, request_id: requestId.current ?? undefined, extend_days: days }), () => { requestId.current = null; setEur(""); setDays(0); close(); });
            }}
          >
            <h2 className="vz-app-h2">Ampliar presupuesto</h2>
            {reduce && <ModeSwitch mode={mode} setMode={setMode} app />}
            <div className="grid grid-cols-2 gap-2" role="group" aria-label="Cuánto añadir">
              {APP_EXTEND_EUR.map((n) => (
                <button key={n} type="button" aria-pressed={cents === n * 100} onClick={() => setEur(String(n))} className={`min-h-[52px] rounded-[14px] border text-[17px] font-extrabold tabular-nums ${cents === n * 100 ? "border-navy bg-navy text-cream" : "border-border bg-surface"}`}>
                  +{formatMoney(n * 100)}
                </button>
              ))}
            </div>
            <div>
              <label htmlFor="extend-eur-app" className="text-sm font-semibold">Otra cantidad (€)</label>
              <input id="extend-eur-app" type="text" inputMode="decimal" autoComplete="off" className="input mt-1" value={eur} onChange={(e) => setEur(e.target.value)} placeholder="€" aria-invalid={!!problem || undefined} />
              {problem && <p className="mt-1 text-sm text-warn">{problem}</p>}
            </div>
            {endDate && dayOptions.length > 1 && (
              <fieldset>
                <legend className="text-sm font-semibold">Alargar la fecha</legend>
                <div className="mt-1 grid grid-cols-3 gap-2">
                  {dayOptions.map((d) => (
                    <button key={d} type="button" aria-pressed={days === d} onClick={() => setDays(d)} className={`min-h-11 rounded-[14px] border text-[15px] font-bold ${days === d ? "border-navy bg-navy text-cream" : "border-border bg-surface"}`}>
                      {d ? `+${d} días` : "Igual"}
                    </button>
                  ))}
                </div>
                <p className="mt-1 text-sm text-muted">Termina el {formatDateEs(days ? addDaysYmd(endDate, days) : endDate)}.</p>
              </fieldset>
            )}
            <p className="text-sm text-muted">
              Puedes ampliar al momento hasta {formatMoney(Math.max(room, 0))}.{cents > room ? " No llega: la ampliación quedará pendiente y se aplicará sola cuando registremos tu ingreso." : ""}
            </p>
            <button className="vz-app-btn w-full" disabled={pending || !cents} aria-busy={pending}>{pending ? "Guardando…" : cents ? (cents > room ? `Pedir ampliación de ${formatMoney(cents)}` : `Ampliar ${formatMoney(cents)}`) : "Elige cuánto"}</button>
            <ResultMsg msg={msg} />
          </form>
        )
      }
    </BottomSheet>
  );
}

/**
 * «Bajar o mover presupuesto» (A10 de la auditoría de Joan, 06/12/2026): quitar parte del presupuesto (vuelve al saldo
 * libre) o pasarla a otra campaña de la organización, por ejemplo de la de creadores a la de macroinfluencers. Desde
 * A10c va dentro de la hoja de «Ampliar presupuesto» (opción «Bajar o mover»). Como mucho `maxCents` (en bruto: lo no
 * gastado ni comprometido, sin bajar del mínimo); la base de datos lo vuelve a comprobar. `budgetGrossCents`: el
 * presupuesto que se está viendo (en bruto: el neto no viaja al navegador), para no aplicar dos veces un doble envío.
 * `app`: con los estilos de la hoja de la app; si no, en línea (web).
 */
function ReduceBudgetForm({ campaignId, budgetGrossCents, maxCents, targets, app = false, onDone, onCancel }: { campaignId: string; budgetGrossCents: number; maxCents: number; targets: { id: string; name: string; macro: boolean }[]; app?: boolean; onDone?: () => void; onCancel?: () => void }) {
  const [eur, setEur] = useState("");
  const [to, setTo] = useState("");
  const { pending, msg, run } = useAction();
  const { cents, problem } = wholeEurInput(eur);
  const tooMuch = cents > maxCents;
  const bad = !!problem;
  const target = targets.find((t) => t.id === to);
  const idp = app ? "reduce-app" : "reduce";
  const label = target ? `Pasar ${cents ? formatMoney(cents) : ""} a «${target.name}»` : `Quitar ${cents ? formatMoney(cents) : ""}`;
  const submitBtn = <button className={app ? "vz-app-btn w-full" : "btn-primary min-h-11 text-xs"} disabled={pending || !cents || tooMuch || maxCents <= 0} aria-busy={pending}>{pending ? "Guardando…" : cents ? label.replace(/\s+/g, " ") : app ? "Elige cuánto" : "Quitar"}</button>;
  return (
    <form
      id="bajar-presupuesto"
      className={app ? "space-y-4" : "flex w-full flex-wrap items-center gap-2 text-xs"}
      onSubmit={(e) => {
        e.preventDefault();
        if (!cents || tooMuch) return;
        run(() => reduceBudgetOrg({ campaign_id: campaignId, amount_eur: cents / 100, expected_budget_gross_cents: budgetGrossCents, to_campaign_id: to || null }), () => { setEur(""); setTo(""); onDone?.(); });
      }}
      onKeyDown={(e) => e.key === "Escape" && onCancel?.()}
    >
      <div>
        <label htmlFor={`${idp}-eur`} className={app ? "text-sm font-semibold" : "sr-only"}>Cuánto quitar (€)</label>
        <input id={`${idp}-eur`} type="text" inputMode="decimal" autoComplete="off" className={app ? "input mt-1" : "input max-w-32"} value={eur} onChange={(e) => setEur(e.target.value)} placeholder="€" aria-invalid={bad || tooMuch || undefined} aria-describedby={`${idp}-help`} />
      </div>
      {targets.length > 0 && (
        <div>
          <label htmlFor={`${idp}-to`} className={app ? "text-sm font-semibold" : "sr-only"}>A dónde va</label>
          <select id={`${idp}-to`} className={app ? "input mt-1" : "input max-w-64"} value={to} onChange={(e) => setTo(e.target.value)}>
            <option value="">A mi saldo libre</option>
            {targets.map((t) => (<option key={t.id} value={t.id}>A «{t.name}»{t.macro ? " (macroinfluencers)" : " (creadores)"}</option>))}
          </select>
        </div>
      )}
      {!app && submitBtn}
      {!app && onCancel && <button type="button" className="btn-ghost min-h-11 text-xs" onClick={onCancel}>Cancelar</button>}
      <p id={`${idp}-help`} className={`${app ? "text-sm" : "w-full"} ${bad || tooMuch ? "text-warn" : "text-muted"}`}>
        {problem
          ? problem
          : maxCents <= 0
            ? "Ahora no se puede bajar: todo el presupuesto está gastado, comprometido con creadores o reservado para premios (o ya está en el mínimo)."
            : tooMuch
              ? `Como mucho puedes quitar ${formatMoney(maxCents)}: el resto está gastado, comprometido con creadores o reservado para premios, o es el mínimo de la campaña.`
              : `Puedes quitar hasta ${formatMoney(maxCents)}. ${target ? `Pasará a «${target.name}».` : "Volverá a tu saldo libre."}`}
      </p>
      {app && submitBtn}
      <ResultMsg msg={msg} className={app ? undefined : "w-full"} />
    </form>
  );
}
