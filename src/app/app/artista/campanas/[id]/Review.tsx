"use client";
import { useEffect, useId, useOptimistic, useRef, useState, useTransition } from "react";
import { Icon } from "@/components/app/icons";
import { formatMoney } from "@/lib/pricing";
import { PriceSlider } from "@/components/app/creator/PriceSlider";
import { eurToCents, formatEurInput, parseEurInput } from "@/lib/money-input";
import { bonusReserveCents, counterOfferProblem, fitPhrase, MIN_REVIEW_COMMENT, VIDEO_PERMISSION_HINT, videosThatFit, WARNING_REASONS, type WarningCategory } from "@/lib/campaign-rules";
import { bonusCents } from "@/lib/bonus";
import { decideProposal, extendDeadlineOrg, removeCreatorOrg, requestBoostCodeOrg, reverseVideoOrg, reviewVideoOrg, warnCreatorOrg, type Result } from "../../actions";
import { READ_ONLY_HINT, ResultMsg, usePanel } from "../../PanelContext";

type Msg = { ok: boolean; text: string } | null;

/** Lanza una acción y muestra el resultado a nivel de página (sobrevive al re-render que trae la propia acción con revalidatePath). */
function useRun() {
  const { flash } = usePanel();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<Msg>(null);
  // `optimistic`: se llama dentro de la transición, antes de esperar al servidor (useOptimistic, App4): si la acción
  // falla, React deshace solo ese estado al acabar la transición y queda el mensaje de error.
  const run = (fn: () => Promise<Result>, okText?: string, after?: (text: string) => void, optimistic?: () => void) =>
    start(async () => {
      optimistic?.();
      const r = await fn();
      if (r.ok) {
        setMsg(null);
        const text = r.info ?? okText ?? "Hecho.";
        flash({ ok: true, text });
        after?.(text);
      } else setMsg({ ok: false, text: r.error ?? "Error" });
    });
  return { pending, msg, setMsg, run };
}

/** Confirmación en dos pasos accesible (#51): el foco va al botón de confirmar y Escape cancela. */
function Confirm({ question, yes, onYes, onNo, pending, danger }: { question: React.ReactNode; yes: string; onYes: () => void; onNo: () => void; pending: boolean; danger?: boolean }) {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => ref.current?.focus(), []);
  return (
    <div role="group" aria-label="Confirmación" className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-foreground/[0.03] px-3 py-2" onKeyDown={(e) => e.key === "Escape" && onNo()}>
      <span className="text-foreground/80">{question}</span>
      <button ref={ref} type="button" className={`btn-primary min-h-11 text-xs ${danger ? "bg-danger" : ""}`} disabled={pending} aria-busy={pending} onClick={onYes}>{pending ? "Guardando…" : yes}</button>
      <button type="button" className="btn-ghost min-h-11 text-xs" onClick={onNo}>No</button>
    </div>
  );
}

/* ---------- Propuestas ---------- */

/** `blocked`: no se puede aceptar ni contraofertar (campaña cerrada); `acceptBlocked`: no se puede aceptar a ese precio (no cabe en la bolsa libre). */
/** `bonusPct` y `bonusPoolLeftCents`: para descontar de lo que cabe la reserva del posible bonus de cada vídeo (como approve_video). */
/**
 * `range`: el rango del creador por su tramo de views (19/11/2026) en el precio que ve el artista, con el recomendado (el
 * centro); `rangeLabel`, el formato con el que se calcula («baile»).
 * La contraoferta se elige con una barra entre su mínimo y su máximo (19/11/2026, sin CPM de campaña).
 */
export function ProposalDecision({ applicationId, status, proposedCents, freeCents, blocked, acceptBlocked = null, suggestedCents, bonusPct = null, bonusPoolLeftCents = null, maxPerCreator = null, range = null, rangeLabel = null, minCents = 100, maxCents = null }: { /** Máximo de la contraoferta en céntimos (en bruto): el máximo del rango del creador guardado al proponer (A2). Con céntimos (L-D2): 12,50 € no se redondea a 12 €. */ maxCents?: number | null; applicationId: string; status: string; proposedCents: number | null; freeCents: number | null; blocked: string | null; acceptBlocked?: string | null; suggestedCents: number | null; bonusPct?: number | null; bonusPoolLeftCents?: number | null; maxPerCreator?: number | null; range?: { minCents: number; maxCents: number; recommendedCents: number } | null; rangeLabel?: string | null; /** Mínimo de la contraoferta en céntimos (en bruto). */ minCents?: number }) {
  const { readOnly } = usePanel();
  const [mode, setMode] = useState<"idle" | "accept" | "counter" | "reject">("idle");
  // Campos independientes (#240): la contraoferta arranca con el recomendado del creador (o la orientación de la campaña),
  // nunca con lo pedido (#151).
  const start = range?.recommendedCents ?? suggestedCents;
  const [counterEur, setCounterEur] = useState(start && start !== proposedCents ? formatEurInput(start / 100) : "");
  const [counterNote, setCounterNote] = useState("");
  const [rejectReason, setRejectReason] = useState("");
  const { pending, msg, run } = useRun();
  const ids = useId();
  // Lo decidido se ve al momento (App4); si el servidor lo rechaza, vuelve a los botones con el error.
  const [optimistic, setOptimistic] = useOptimistic<"accepted" | "countered" | "rejected" | null>(null);
  if (status !== "requested" && status !== "countered") return null;
  if (optimistic) return <p role="status" className="text-xs font-semibold text-foreground/80">{optimistic === "accepted" ? "Propuesta aceptada." : optimistic === "countered" ? "Contraoferta enviada." : "Propuesta rechazada."}</p>;
  if (readOnly) return <p className="text-xs text-muted">{READ_ONLY_HINT}.</p>;
  // Rechazar (o retirar la contraoferta) se puede siempre que la propuesta siga abierta, también con la campaña
  // pausada (canRejectProposal); aceptar y contraofertar, solo con la campaña abierta a creadores.
  const isCounter = status === "countered";
  const canDecide = !isCounter && !blocked;
  // Límites de la barra en euros con céntimos (L-D2): su rango, sin pasar de lo libre del presupuesto (si no, no cabría
  // ni un vídeo). Antes se redondeaban a euros enteros y una banda de 12,50–12,50 € quedaba en «de 13 a 12».
  const minEur = minCents / 100;
  const sliderMin = range ? Math.max(minCents, range.minCents) / 100 : minEur;
  const rangeCap = range ? (freeCents != null ? Math.min(range.maxCents, freeCents) : range.maxCents) : null;
  const sliderCapCents = maxCents != null ? Math.min(maxCents, rangeCap ?? maxCents) : rangeCap;
  const sliderCap = sliderCapCents != null ? sliderCapCents / 100 : null;
  const sliderMax = sliderCap != null && sliderCap > sliderMin ? sliderCap : null;
  // Texto con su propio analizador (C10): «12,50», «12.5» o «12 €».
  const counterParsed = parseEurInput(counterEur);
  const counterCents = counterParsed == null ? 0 : eurToCents(counterParsed);
  // Dentro del rango del creador guardado al proponer (A2 de la auditoría de Joan): la base de datos lo vuelve a comprobar.
  const problem =
    counterEur.trim() === ""
      ? null
      : counterParsed == null
        ? "Escribe la contraoferta en euros, por ejemplo 12 o 12,50."
        : counterCents < minCents
        ? `La contraoferta tiene que ser de al menos ${formatMoney(minCents)} por vídeo.`
        : maxCents != null && counterCents > maxCents
          ? `La contraoferta puede ser como mucho de ${formatMoney(maxCents)} por vídeo (el máximo de este creador).`
          : counterOfferProblem(counterCents, proposedCents, freeCents);
  const bonusOf = (price: number | null) => (bonusPct != null ? bonusCents(price, bonusPct) : null);
  const fitAccept = videosThatFit(freeCents, proposedCents ?? 0, bonusOf(proposedCents), bonusPoolLeftCents);
  const fitCounter = videosThatFit(freeCents, counterCents, bonusOf(counterCents), bonusPoolLeftCents);
  const withBonus = (price: number | null) => (bonusOf(price) ? " (con la reserva de su posible bonus por vídeo)" : "");
  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
  const expected = proposedCents;
  return (
    <div className="space-y-2 text-xs">
      {mode === "idle" && blocked && !isCounter && <p className="text-muted">{blocked}</p>}
      {mode === "idle" && !blocked && acceptBlocked && !isCounter && <p className="text-muted">{acceptBlocked}</p>}
      {mode === "idle" && (
        <div className="flex flex-wrap gap-1.5">
          {canDecide && !acceptBlocked && <button type="button" className="btn-primary min-h-11 text-xs" onClick={() => setMode("accept")}><Icon name="check" size={12} /> Aceptar {formatMoney(proposedCents)}</button>}
          {canDecide && <button type="button" className="btn-secondary min-h-11 text-xs" onClick={() => setMode("counter")}>Contraoferta</button>}
          <button type="button" className="btn-ghost min-h-11 text-xs text-danger" onClick={() => setMode("reject")}>{isCounter ? "Retirar contraoferta" : "Rechazar"}</button>
        </div>
      )}
      {mode === "accept" && (
        <Confirm
          question={<>¿Aceptar a <strong className="text-foreground">{formatMoney(proposedCents)}</strong>/vídeo?{fitAccept != null ? ` ${cap(fitPhrase(fitAccept, maxPerCreator, proposedCents ?? 0))}${withBonus(proposedCents)}.` : ""}{fitAccept === 0 && maxPerCreator == null ? " Ojo: ahora no cabe ninguno." : ""}</>}
          yes="Sí, aceptar"
          pending={pending}
          onYes={() => run(() => decideProposal({ action: "accept", application_id: applicationId, expected_cents: expected }), undefined, () => setMode("idle"), () => setOptimistic("accepted"))}
          onNo={() => setMode("idle")}
        />
      )}
      {mode === "counter" && (
        <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); if (!problem && counterCents) run(() => decideProposal({ action: "counter", application_id: applicationId, expected_cents: expected, counter_eur: counterCents / 100, note: counterNote }), undefined, () => setMode("idle"), () => setOptimistic("countered")); }}>
          {sliderMax != null && range ? (
            // Barra entre el mínimo y el máximo de su rango (19/11/2026): lo que se acuerde es lo que descuenta la bolsa.
            <div className="w-full rounded-lg border border-border bg-background p-3">
              <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
                <span className="font-semibold text-foreground">Tu contraoferta por vídeo</span>
                <span className="text-muted">
                  Su rango{rangeLabel ? ` en ${rangeLabel}` : ""}: de {formatMoney(range.minCents).replace(/\s?€$/, "")} a {formatMoney(range.maxCents)} ·{" "}
                  <button type="button" className="font-semibold text-foreground underline underline-offset-2" onClick={() => setCounterEur(formatEurInput(range.recommendedCents / 100))}>recomendado {formatMoney(range.recommendedCents)}</button>
                </span>
              </div>
              <PriceSlider id={`${ids}-c`} label="Contraoferta en euros por vídeo" value={counterParsed ?? sliderMin} onChange={(eur) => setCounterEur(Number.isFinite(eur) ? formatEurInput(eur) : "")} min={sliderMin} max={sliderMax} inputMin={minEur} />
            </div>
          ) : (
            <>
              <label htmlFor={`${ids}-c`} className="sr-only">Contraoferta en euros por vídeo</label>
              <input id={`${ids}-c`} type="text" inputMode="decimal" autoComplete="off" className="input max-w-28" value={counterEur} onChange={(e) => setCounterEur(e.target.value)} placeholder="€" aria-describedby={`${ids}-ch`} required autoFocus />
              <span className="text-muted">€ por vídeo</span>
            </>
          )}
          <label htmlFor={`${ids}-n`} className="sr-only">Nota para el creador (opcional)</label>
          <input id={`${ids}-n`} className="input max-w-56" placeholder="Nota para el creador (opcional)" value={counterNote} maxLength={500} onChange={(e) => setCounterNote(e.target.value)} />
          <button className="btn-primary min-h-11 text-xs" disabled={pending || !counterCents || !!problem} aria-busy={pending}>{pending ? "Enviando…" : "Enviar contraoferta"}</button>
          <button type="button" className="btn-ghost min-h-11 text-xs" onClick={() => setMode("idle")}>Cancelar</button>
          <p id={`${ids}-ch`} className={`w-full ${problem ? "text-warn" : "text-muted"}`}>{problem ?? (counterCents && fitCounter != null ? `A este precio, ${fitPhrase(fitCounter, maxPerCreator, counterCents)}${withBonus(counterCents)}.` : "En euros (con céntimos si quieres: 12,50). Lo verá el creador, que puede aceptarla o retirarse.")}</p>
        </form>
      )}
      {mode === "reject" && (
        <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); run(() => decideProposal({ action: "reject", application_id: applicationId, expected_cents: expected, reason: rejectReason }), undefined, () => setMode("idle"), () => setOptimistic("rejected")); }}>
          {isCounter && <p className="w-full text-muted">Retirar la contraoferta cierra la propuesta (queda rechazada) y se lo decimos al creador.</p>}
          <label htmlFor={`${ids}-r`} className="sr-only">Motivo del rechazo (opcional, lo verá el creador)</label>
          <input id={`${ids}-r`} className="input max-w-72" placeholder="Motivo (opcional, lo verá el creador)" value={rejectReason} maxLength={500} onChange={(e) => setRejectReason(e.target.value)} autoFocus />
          <button className="btn-secondary min-h-11 text-xs text-danger" disabled={pending} aria-busy={pending}>{pending ? "Guardando…" : isCounter ? "Retirar y rechazar" : "Confirmar rechazo"}</button>
          <button type="button" className="btn-ghost min-h-11 text-xs" onClick={() => setMode("idle")}>Cancelar</button>
        </form>
      )}
      <ResultMsg msg={msg} />
    </div>
  );
}

/* ---------- Vídeos ---------- */

/**
 * `priceCents`: lo que se pagará al aprobar (mismo cálculo que la aprobación). `blocked`: motivo por el que no se puede
 * aprobar. `changesBlocked`: por qué no se pueden pedir cambios (la campaña ya no admite subidas): solo aprobar o rechazar.
 */
/** `canDecide`: el responsable o un miembro con el permiso de aprobar vídeos (S3-4); si no, se explica a quién pedirlo. */
export function VideoDecision({ videoId, status, payOn = "approval", priceCents, bonusCents: bonus = null, bonusPoolLeftCents = null, freeCents, leftAfterCents = null, blocked, changesBlocked, canDecide = true }: { /** Ya no cambia nada (el botón dice «Pedir cambios» también en la app); se deja por compatibilidad. */ app?: boolean; videoId: string; status: string; payOn?: "approval" | "publication"; priceCents: number | null; bonusCents?: number | null; bonusPoolLeftCents?: number | null; freeCents: number | null; leftAfterCents?: number | null; blocked?: string; changesBlocked?: string; canDecide?: boolean }) {
  const { readOnly } = usePanel();
  const [comment, setComment] = useState("");
  const [arm, setArm] = useState<"approved" | "rejected" | null>(null);
  const { pending, msg, setMsg, run } = useRun();
  const id = useId();
  // La revisión se ve al momento (App4); si el servidor la rechaza, vuelven los botones con el error.
  const [optimistic, setOptimistic] = useOptimistic<"approved" | "changes_requested" | "rejected" | null>(null);
  if (status !== "submitted" && status !== "changes_requested") return null;
  if (readOnly) return <p className="text-xs text-muted">{READ_ONLY_HINT}.</p>;
  if (!canDecide) return <p className="text-xs text-muted">{VIDEO_PERMISSION_HINT}</p>;
  if (optimistic) return <p role="status" className="text-xs font-semibold text-foreground/80">{optimistic === "approved" ? (payOn === "publication" ? "Vídeo dado por bueno." : "Vídeo aprobado.") : optimistic === "changes_requested" ? "Cambios pedidos." : "Vídeo rechazado."}</p>;
  const needsComment = (st: "changes_requested" | "rejected") => {
    if (comment.trim().length >= MIN_REVIEW_COMMENT) return false;
    setMsg({ ok: false, text: st === "changes_requested" ? "Escribe qué tiene que cambiar (mínimo 5 caracteres)." : "Explica por qué no lo apruebas (mínimo 5 caracteres)." });
    return true;
  };
  const send = (st: "approved" | "changes_requested" | "rejected") => run(() => reviewVideoOrg({ video_id: videoId, status: st, comment }), undefined, () => setArm(null), () => setOptimistic(st));
  // Al aprobar se reserva además su posible bonus (misma regla que approve_video): no queda libre.
  const reserve = freeCents != null && priceCents != null ? bonusReserveCents(bonus, bonusPoolLeftCents, freeCents - priceCents) : 0;
  // «Quedarán X libres»: la cifra de la barra de la campaña (leftAfterCents) si la hay; si no, la cuenta con lo libre.
  const leftAfter = leftAfterCents != null ? Math.max(0, leftAfterCents - reserve) : freeCents != null && priceCents != null ? freeCents - priceCents - reserve : null;
  const reserveText = reserve > 0 ? ` (se reservan ${formatMoney(reserve)} para su posible bonus)` : "";
  return (
    <div className="space-y-2 text-xs">
      <label htmlFor={id} className="sr-only">Comentario para el creador</label>
      <textarea id={id} className="input min-h-16" placeholder="Comentario para el creador: qué cambiar, por qué no, qué te ha gustado… (obligatorio para pedir cambios o rechazar)" value={comment} onChange={(e) => setComment(e.target.value)} maxLength={1000} />
      {arm === "approved" ? (
        <Confirm
          question={
            payOn === "publication" ? (
              <>¿Dar por bueno el vídeo? <strong className="text-foreground">{formatMoney(priceCents)}</strong> quedan comprometidos en el presupuesto y se cargan cuando se verifique la publicación.{leftAfter != null ? ` Quedarán ${formatMoney(leftAfter)} libres${reserveText}.` : ""}</>
            ) : (
              <>¿Aprobar y pagar <strong className="text-foreground">{formatMoney(priceCents)}</strong> del presupuesto?{leftAfter != null ? ` Quedarán ${formatMoney(leftAfter)} libres${reserveText}.` : ""} Si te equivocas, el responsable puede anularlo en las 48 h siguientes y recuperar el importe.</>
            )
          }
          yes={payOn === "publication" ? "Sí, dar por bueno" : "Sí, aprobar y pagar"}
          pending={pending}
          onYes={() => send("approved")}
          onNo={() => setArm(null)}
        />
      ) : arm === "rejected" ? (
        <Confirm question="¿Rechazar este vídeo? Es definitivo: el creador tendría que subir otro distinto." yes="Sí, rechazar" danger pending={pending} onYes={() => send("rejected")} onNo={() => setArm(null)} />
      ) : (
        <div className="flex flex-wrap gap-1.5">
          <button type="button" className="btn-primary min-h-11 text-xs" disabled={pending || !!blocked} aria-describedby={blocked ? `${id}-b` : undefined} onClick={() => setArm("approved")}><Icon name="check" size={12} /> {payOn === "publication" ? "Dar por bueno" : priceCents != null ? `Aprobar y pagar ${formatMoney(priceCents)}` : "Aprobar vídeo"}</button>
          {status === "submitted" && !changesBlocked && <button type="button" className="btn-secondary min-h-11 text-xs" disabled={pending} aria-busy={pending} onClick={() => !needsComment("changes_requested") && send("changes_requested")}>Pedir cambios</button>}
          <button type="button" className="btn-ghost min-h-11 text-xs text-danger" disabled={pending} onClick={() => !needsComment("rejected") && setArm("rejected")}>Rechazar</button>
        </div>
      )}
      {blocked && <p id={`${id}-b`} className="text-muted">{blocked}</p>}
      {status === "submitted" && changesBlocked && <p className="text-muted">{changesBlocked}</p>}
      <ResultMsg msg={msg} />
    </div>
  );
}

/** Anular una aprobación hecha por error (#142), solo el responsable, en 48 h (aunque ya esté publicado: pregunta 5 de Codex). */
export function ReverseApproval({ videoId, amountCents, paid = true }: { videoId: string; amountCents: number | null; paid?: boolean }) {
  const { readOnly } = usePanel();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const { pending, msg, run } = useRun();
  const id = useId();
  if (readOnly) return null;
  if (!open) return <button type="button" className="btn-ghost min-h-11 text-xs text-foreground/80" onClick={() => setOpen(true)}>Anular aprobación</button>;
  return (
    <form className="flex flex-wrap items-center gap-2 text-xs" onSubmit={(e) => { e.preventDefault(); run(() => reverseVideoOrg({ video_id: videoId, reason }), undefined, () => setOpen(false)); }}>
      <label htmlFor={id} className="sr-only">Motivo de la anulación (lo verá el creador)</label>
      <input id={id} className="input max-w-72" value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} placeholder="Motivo (lo verá el creador)" autoFocus />
      <button className="btn-secondary min-h-11 text-xs text-danger" disabled={pending || reason.trim().length < 5} aria-busy={pending}>{pending ? "Anulando…" : paid ? `Anular y recuperar ${formatMoney(amountCents)}` : "Anular la aprobación"}</button>
      <button type="button" className="btn-ghost min-h-11 text-xs" onClick={() => setOpen(false)}>Cancelar</button>
      <ResultMsg msg={msg} className="w-full" />
    </form>
  );
}

/* ---------- Creadores dentro ---------- */

/** `extendHours`: horas de «Darle más tiempo» si aún se puede (una vez, dentro de la ventana del artista); null, no. */
export function CreatorTools({ applicationId, overdue, extendHours = null }: { applicationId: string; overdue: boolean; extendHours?: number | null }) {
  const { readOnly } = usePanel();
  const [mode, setMode] = useState<"idle" | "remove" | "warn">("idle");
  const [category, setCategory] = useState<WarningCategory>(overdue ? "plazo" : "brief");
  const [reason, setReason] = useState("");
  const { pending, msg, setMsg, run } = useRun();
  const id = useId();
  if (readOnly) return null;
  // El aviso flotante se va a los 7 s y el formulario se cierra: la confirmación del aviso se queda también junto al
  // botón (en las pruebas en el navegador pasaba desapercibida). La baja saca al creador de la lista: le basta el flotante.
  const submit = () => {
    const warn = mode === "warn";
    run(() => (warn ? warnCreatorOrg({ application_id: applicationId, category, reason }) : removeCreatorOrg({ application_id: applicationId, reason })), undefined, (text) => {
      setMode("idle");
      setReason("");
      if (warn) setMsg({ ok: true, text });
    });
  };
  return (
    <div className="text-xs">
      {mode === "idle" ? (
        <div className="flex flex-wrap gap-1.5">
          {overdue && extendHours != null && <button type="button" className="btn-secondary min-h-11 text-xs" disabled={pending} aria-busy={pending} onClick={() => run(() => extendDeadlineOrg({ application_id: applicationId }))}><Icon name="clock" size={12} /> Darle {extendHours} horas más</button>}
          <button type="button" className="btn-ghost min-h-11 text-xs text-warn" onClick={() => { setMsg(null); setMode("warn"); }}><span aria-hidden="true">⚠</span> Dar un aviso</button>
          <button type="button" className="btn-ghost min-h-11 text-xs text-danger" onClick={() => setMode("remove")}>Dar de baja</button>
        </div>
      ) : (
        <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); submit(); }}>
          {mode === "warn" && (
            <>
              <label htmlFor={`${id}-k`} className="sr-only">Tipo de aviso</label>
              <select id={`${id}-k`} className="input max-w-56" value={category} onChange={(e) => setCategory(e.target.value as WarningCategory)}>
                {Object.entries(WARNING_REASONS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
            </>
          )}
          <label htmlFor={`${id}-r`} className="sr-only">{mode === "remove" ? "Motivo de la baja (lo verá el creador)" : "Explicación del aviso (lo verá el creador)"}</label>
          <input id={`${id}-r`} className="input max-w-72" value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} placeholder={mode === "remove" ? "Motivo de la baja (lo verá el creador)" : "Explica el aviso (lo verá el creador)"} autoFocus />
          <button className={`btn-secondary min-h-11 text-xs ${mode === "remove" ? "text-danger" : "text-warn"}`} disabled={pending || reason.trim().length < 5} aria-busy={pending}>{pending ? "Enviando…" : mode === "remove" ? "Confirmar baja" : "Enviar aviso"}</button>
          <button type="button" className="btn-ghost min-h-11 text-xs" onClick={() => setMode("idle")}>Cancelar</button>
          <p className="w-full text-muted">{mode === "remove" ? "Sale de la campaña y sus vídeos pendientes se cierran. Los aprobados se mantienen." : "Un aviso por creador y campaña cada 14 días. Con 3 avisos en 90 días, Ritmya revisa su cuenta."}</p>
        </form>
      )}
      <ResultMsg msg={msg} />
    </div>
  );
}

/**
 * Boost code de un vídeo aprobado (especificación de RITMYA, Aprobaciones → Aprobados): «Pedir boost code»; después,
 * «Boost code pedido»; cuando el creador lo envía, el código con «Copiar».
 */
export function BoostCode({ videoId, requested, code, canRequest }: { videoId: string; requested: boolean; code: string | null; canRequest: boolean }) {
  const { readOnly } = usePanel();
  const { pending, msg, run } = useRun();
  const [copied, setCopied] = useState(false);
  if (code) {
    return (
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="font-semibold">Boost code:</span>
        <code className="max-w-full truncate rounded-md bg-foreground/[0.06] px-2 py-1 font-mono text-[13px] select-all">{code}</code>
        <button type="button" className="btn-secondary min-h-11 text-xs" onClick={() => navigator.clipboard?.writeText(code).then(() => setCopied(true), () => setCopied(false))}>
          <Icon name="check" size={12} /> {copied ? "Copiado" : "Copiar"}
        </button>
        <span className="sr-only" role="status">{copied ? "Boost code copiado" : ""}</span>
      </div>
    );
  }
  if (requested) return <p className="text-xs font-semibold text-muted">Boost code pedido · esperando al creador</p>;
  if (readOnly || !canRequest) return null;
  return (
    <div className="text-xs">
      <button type="button" className="btn-secondary min-h-11 text-xs" disabled={pending} aria-busy={pending} onClick={() => run(() => requestBoostCodeOrg({ video_id: videoId }))}>
        {pending ? "Pidiendo…" : "Pedir boost code"}
      </button>
      <ResultMsg msg={msg} />
    </div>
  );
}
