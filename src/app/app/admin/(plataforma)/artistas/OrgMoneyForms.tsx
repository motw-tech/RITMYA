"use client";
import { useActionState, useId, useRef, useState } from "react";
import { useUpload } from "@/components/app/creator/useUpload";
import { keepOnSubmit } from "@/lib/keep-form";
import { formatMoney } from "@/lib/pricing";
import { DEFAULT_VAT_PCT, baseFromTotal, computeVat, eurosToCents } from "@/lib/invoices";
import type { ActionState } from "@/lib/action-state";
import { FieldError, FormMsg, fieldA11y } from "@/components/app/FormMsg";
import { ConfirmButton } from "@/components/app/ConfirmButton";
import { addOrgTransaction, issueOrgInvoice, orgInvoiceContext, rectifyOrgInvoice, registerOrgInvoice, reverseOrgTransaction, setOrgCreditLimit, setOrgInvoiceStatus, voidOrgInvoice } from "./actions";

const newRequestId = () => globalThis.crypto?.randomUUID?.() ?? "";

/** Ingreso, ajuste o devolución. Cada envío lleva un request_id: un doble clic no duplica el movimiento. */
export function OrgTransactionForm({ orgId, orgName, servicePct }: { orgId: string; orgName: string; servicePct: number }) {
  const [kind, setKind] = useState("deposit");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const uid = useId();
  // Mismo request_id para todos los envíos de este movimiento (doble clic, reintento) hasta que se guarda.
  const requestId = useRef<string | null>(null);
  const [state, action, pending] = useActionState(async (prev: ActionState, fd: FormData) => {
    requestId.current ??= newRequestId();
    fd.set("request_id", requestId.current);
    const r = await addOrgTransaction(prev, fd);
    if (r.ok) {
      // Tras guardar: formulario vacío y un request_id nuevo para el siguiente movimiento.
      requestId.current = null;
      setAmount("");
      setReason("");
    }
    return r;
  }, {} as ActionState);
  const cents = Math.round((Number(amount) || 0) * 100);
  // El servicio del ingreso es siempre el de la organización (el que se usa para enseñarle el total): si fuera otro, su
  // saldo no cuadraría con lo que pagó (docs/precios-y-comisiones.md). No se edita aquí: se cambia en la organización.
  const fee = Math.round((cents * servicePct) / 100);
  const wrongSign = (kind === "deposit" && cents < 0) || (kind === "refund" && cents > 0);
  const what = kind === "deposit" ? "un ingreso" : kind === "refund" ? "una devolución" : "un ajuste";
  return (
    <form action={action} className="grid grid-cols-1 gap-2 sm:grid-cols-[150px_110px_minmax(0,1fr)_auto]">
      <input type="hidden" name="org_id" value={orgId} />
      <label className="sr-only" htmlFor={`${uid}-kind`}>Tipo de movimiento</label>
      <select id={`${uid}-kind`} name="kind" className="input text-xs" value={kind} onChange={(e) => setKind(e.target.value)}>
        <option value="deposit">Ingreso recibido (+)</option>
        <option value="adjustment">Ajuste (+ / −)</option>
        <option value="refund">Devolución (−)</option>
      </select>
      <label className="sr-only" htmlFor={`${uid}-amount`}>Importe en euros</label>
      <input id={`${uid}-amount`} name="amount_eur" type="number" step="0.01" className="input text-xs" placeholder={kind === "refund" ? "−€" : "€"} required value={amount} onChange={(e) => setAmount(e.target.value)} {...fieldA11y(state, "amount_eur")} />
      <label className="sr-only" htmlFor={`${uid}-reason`}>Motivo (lo ve la organización)</label>
      <input id={`${uid}-reason`} name="reason" className="input text-xs" placeholder="Motivo (lo ve la organización): transferencia recibida, compensación por…" required value={reason} onChange={(e) => setReason(e.target.value)} {...fieldA11y(state, "reason")} />
      <ConfirmButton
        label="Añadir"
        className="btn-primary text-xs"
        pending={pending}
        disabled={wrongSign || !cents || reason.trim().length < 3}
        confirmLabel="Sí, registrar"
        effect={<>Registra {what} de <strong>{formatMoney(cents)}</strong> a <strong>{orgName}</strong>{kind === "deposit" && fee > 0 ? <> (−{formatMoney(fee)} de servicio: quedan {formatMoney(cents - fee)} de saldo)</> : null}. Lo verá en su saldo.</>}
      />
      {wrongSign && <p className="text-xs text-danger sm:col-span-4">{kind === "deposit" ? "Un ingreso es positivo. Para quitar saldo usa una devolución o un ajuste." : "Una devolución resta saldo: escribe el importe en negativo."}</p>}
      {kind === "deposit" && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted sm:col-span-4">
          <span>Servicio Ritmya: {Number(servicePct.toFixed(2))} %{cents > 0 ? <> → se descuentan <strong className="text-foreground">{formatMoney(fee)}</strong> y quedan <strong className="text-foreground">{formatMoney(cents - fee)}</strong> de saldo para campañas.</> : " · se crea un movimiento aparte que la organización ve en su saldo."}</span>
        </div>
      )}
      <FormMsg state={state} okText="" className="sm:col-span-4" />
    </form>
  );
}

/** Anular un movimiento con contra-asiento (pide el motivo). */
export function OrgTxReverse({ id, orgId, amountLabel }: { id: string; orgId: string; amountLabel: string }) {
  const [state, action, pending] = useActionState(reverseOrgTransaction, {} as ActionState);
  const [arm, setArm] = useState(false);
  const uid = useId();
  if (state.ok) return <FormMsg state={state} okText="" />;
  if (!arm) return <button type="button" className="btn-ghost px-2 text-[11px] text-muted hover:text-danger" onClick={() => setArm(true)}>Anular</button>;
  return (
    <form onSubmit={keepOnSubmit(action)} className="flex w-full flex-wrap items-center gap-1">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="org_id" value={orgId} />
      <label className="sr-only" htmlFor={uid}>Motivo de la anulación</label>
      <input id={uid} name="reason" className="input flex-1 text-xs" placeholder="Motivo de la anulación (lo ve la organización)" required minLength={3} />
      <ConfirmButton label="Anular" danger className="btn-secondary px-2 text-xs" pending={pending} confirmLabel="Sí, anular" effect={<>Crea un contra-asiento de {amountLabel} (y de su comisión, si la tiene).</>} />
      <button type="button" className="btn-ghost px-2 text-xs" onClick={() => setArm(false)}>No</button>
      <FormMsg state={state} className="w-full" />
    </form>
  );
}

/** Crédito permitido (#316): hasta cuánto puede quedar en negativo el saldo al pagar vídeos y bonus. */
export function OrgCreditForm({ orgId, orgName, creditCents }: { orgId: string; orgName: string; creditCents: number }) {
  const [state, action, pending] = useActionState(setOrgCreditLimit, {} as ActionState);
  const [value, setValue] = useState(creditCents ? String(creditCents / 100) : "");
  const uid = useId();
  const cents = Math.round((Number(value) || 0) * 100);
  return (
    <form action={action} className="mt-3 flex flex-wrap items-end gap-2 border-t border-border pt-3">
      <input type="hidden" name="org_id" value={orgId} />
      <div>
        <label className="label" htmlFor={`${uid}-credit`}>Crédito permitido (€)</label>
        <input id={`${uid}-credit`} name="credit_eur" type="number" step="0.01" min="0" className="input max-w-32 text-xs" placeholder="0" value={value} onChange={(e) => setValue(e.target.value)} {...fieldA11y(state, "credit_eur")} />
      </div>
      <ConfirmButton
        label="Guardar crédito"
        className="btn-secondary text-xs"
        pending={pending}
        disabled={cents === creditCents}
        confirmLabel="Sí, guardar"
        effect={cents ? <>El saldo de <strong>{orgName}</strong> podrá quedar hasta <strong>−{formatMoney(cents)}</strong> al pagar vídeos y bonus.</> : <>{orgName} solo podrá gastar el saldo que tenga ingresado.</>}
      />
      <p className="w-full text-xs text-muted">Saldo negativo que admite la organización al aprobar vídeos y bonus (p. ej. con un ingreso acordado que aún no ha llegado). 0 = sin crédito.</p>
      <FieldError state={state} name="credit_eur" />
      <FormMsg state={state} okText="Guardado." className="w-full" />
    </form>
  );
}

type DepositOption = { id: string; label: string };

export function OrgInvoiceUpload({ orgId, deposits }: { orgId: string; deposits: DepositOption[] }) {
  // Al guardar se vuelve a montar el formulario: vacío y sin el PDF anterior (un segundo clic no duplica).
  const [round, setRound] = useState(0);
  const [saved, setSaved] = useState<string | null>(null);
  return (
    <>
      <OrgInvoiceUploadForm key={round} orgId={orgId} deposits={deposits} onSaved={(info) => { setSaved(info); setRound((n) => n + 1); }} />
      <div role="status" aria-live="polite">{saved && <p className="mt-2 text-sm text-ok">{saved}</p>}</div>
    </>
  );
}

function OrgInvoiceUploadForm({ orgId, deposits, onSaved }: { orgId: string; deposits: DepositOption[]; onSaved: (info: string) => void }) {
  const [state, action, pending] = useActionState(async (prev: ActionState, fd: FormData) => {
    const r = await registerOrgInvoice(prev, fd);
    if (r.ok) onSaved(r.info ?? "Factura guardada.");
    return r;
  }, {} as ActionState);
  const [path, setPath] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [status, setStatus] = useState("pending");
  const { upload, progress, error } = useUpload("privado");
  const uid = useId();
  const id = (n: string) => `${uid}-${n}`;
  return (
    <form onSubmit={keepOnSubmit(action)} className="grid grid-cols-1 gap-2 sm:grid-cols-2">
      <input type="hidden" name="org_id" value={orgId} />
      {path && <input type="hidden" name="file_path" value={path} />}
      <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-border px-3 py-2 text-xs hover:border-brand sm:col-span-2">
        <span className="truncate">{progress === "uploading" ? "Subiendo…" : fileName ?? "Elegir el PDF de la factura"}</span>
        <input
          type="file"
          accept="application/pdf"
          className="sr-only"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            const up = await upload(f, `orgs/${orgId}/facturas`, { maxMb: 20, accept: /^application\/pdf$/, acceptText: "Sube un PDF." });
            if (up) {
              setPath(up.path);
              setFileName(f.name);
            }
          }}
        />
      </label>
      <div>
        <label className="label" htmlFor={id("number")}>Nº de factura</label>
        <input id={id("number")} name="number" className="input text-xs" placeholder="2026-014" required {...fieldA11y(state, "number")} />
        <FieldError state={state} name="number" />
      </div>
      <div>
        <label className="label" htmlFor={id("amount")}>Importe total (€)</label>
        <input id={id("amount")} name="amount_eur" type="number" step="0.01" min="0" className="input text-xs" required {...fieldA11y(state, "amount_eur")} />
      </div>
      <div>
        <label className="label" htmlFor={id("concept")}>Concepto</label>
        <input id={id("concept")} name="concept" className="input text-xs" placeholder="Campaña «Me Encanta» · noviembre" />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="label" htmlFor={id("date")}>Fecha</label>
          <input id={id("date")} name="issued_at" type="date" className="input text-xs" />
        </div>
        <div>
          <label className="label" htmlFor={id("status")}>Estado</label>
          <select id={id("status")} name="status" className="input text-xs" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="pending">Pendiente de pago</option>
            <option value="paid">Ya pagada</option>
          </select>
        </div>
      </div>
      {status === "paid" && (
        <div className="sm:col-span-2">
          <label className="label" htmlFor={id("deposit")}>Ingreso que la cubre</label>
          <select id={id("deposit")} name="deposit_id" className="input text-xs" defaultValue="">
            <option value="">Ninguno (regístralo en «Saldo» si aún no está)</option>
            {deposits.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
          </select>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
        <button className="btn-primary text-xs" disabled={pending || !path}>{pending ? "Guardando…" : "Guardar factura"}</button>
        {error && <span role="alert" className="text-xs text-danger">{error}</span>}
        {state.error && <FormMsg state={state} />}
      </div>
    </form>
  );
}

/**
 * «Emitir factura»: concepto y base imponible; el IVA y el total se ven al escribir. Al guardar, la plataforma le da el
 * siguiente número de la serie («2026-R01»…) y el PDF queda disponible para el admin y para el equipo de la organización.
 * `blocked`: lo que falta (datos del emisor o de la organización) para poder emitir.
 */
export function OrgInvoiceIssue({ orgId, orgName, deposits, blocked }: { orgId: string; orgName: string; deposits: DepositOption[]; blocked: string | null }) {
  const [round, setRound] = useState(0);
  const [saved, setSaved] = useState<{ info: string; id?: string } | null>(null);
  return (
    <>
      <OrgInvoiceIssueForm key={round} orgId={orgId} orgName={orgName} deposits={deposits} blocked={blocked} onSaved={(info, id) => { setSaved({ info, id }); setRound((n) => n + 1); }} />
      <div role="status" aria-live="polite">
        {saved && (
          <p className="mt-2 text-sm text-ok">
            {saved.info}{" "}
            {saved.id && <a href={`/app/admin/dinero/facturas/pdf?id=${saved.id}`} target="_blank" rel="noreferrer" className="text-brand hover:underline">Ver PDF</a>}
          </p>
        )}
      </div>
    </>
  );
}

function OrgInvoiceIssueForm({ orgId, orgName, deposits, blocked, onSaved }: { orgId: string; orgName: string; deposits: DepositOption[]; blocked: string | null; onSaved: (info: string, id?: string) => void }) {
  const [state, action, pending] = useActionState(async (prev: ActionState, fd: FormData) => {
    const r = await issueOrgInvoice(prev, fd);
    if (r.ok) onSaved(r.info ?? "Factura emitida.", r.id);
    return r;
  }, {} as ActionState);
  const [base, setBase] = useState("");
  const [concept, setConcept] = useState("");
  const [status, setStatus] = useState("pending");
  // «total»: lo escrito ya lleva el IVA (p. ej. un ingreso de 1.000 € con IVA incluido): la base sale de ahí y el total
  // de la factura es exactamente ese importe (13/11/2026: un ingreso de 1.000 € salía facturado a 1.210 €).
  const [mode, setMode] = useState<"base" | "total">("base");
  const uid = useId();
  const id = (n: string) => `${uid}-${n}`;
  const cents = eurosToCents(base);
  const vat = cents != null && cents > 0 ? computeVat(mode === "total" ? baseFromTotal(cents, DEFAULT_VAT_PCT) : cents, DEFAULT_VAT_PCT) : null;
  return (
    <form onSubmit={keepOnSubmit(action)} className="grid grid-cols-1 gap-2 sm:grid-cols-2">
      <input type="hidden" name="org_id" value={orgId} />
      {blocked && <p role="alert" className="text-xs text-danger sm:col-span-2">{blocked}</p>}
      <div className="sm:col-span-2">
        <label className="label" htmlFor={id("concept")}>Concepto</label>
        <input id={id("concept")} name="concept" className="input text-xs" placeholder="Campaña «Me Encanta» · noviembre" required minLength={3} maxLength={200} value={concept} onChange={(e) => setConcept(e.target.value)} {...fieldA11y(state, "concept")} />
        <FieldError state={state} name="concept" />
      </div>
      <div>
        <label className="label" htmlFor={id("mode")}>El importe es</label>
        <select id={id("mode")} name="amount_mode" className="input mb-2 text-xs" value={mode} onChange={(e) => setMode(e.target.value === "total" ? "total" : "base")}>
          <option value="base">La base imponible (se suma el IVA)</option>
          <option value="total">El total con IVA incluido (lo que ha pagado)</option>
        </select>
        <label className="label" htmlFor={id("base")}>{mode === "total" ? "Total con IVA (€)" : "Base imponible (€)"}</label>
        <input id={id("base")} name="base_eur" inputMode="decimal" className="input text-xs" placeholder="1.000,00" required value={base} onChange={(e) => setBase(e.target.value)} {...fieldA11y(state, "base_eur")} />
        <FieldError state={state} name="base_eur" />
      </div>
      <div className="text-xs">
        <p className="label">IVA {DEFAULT_VAT_PCT} % y total</p>
        <p className="py-2">{vat ? <>IVA {formatMoney(vat.vat_cents)} · <strong>Total {formatMoney(vat.total_cents)}</strong></> : <span className="text-muted">{mode === "total" ? "Escribe el total con IVA." : "Escribe la base imponible."}</span>}</p>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:col-span-2">
        <div>
          <label className="label" htmlFor={id("date")}>Fecha de emisión</label>
          <input id={id("date")} name="issued_at" type="date" className="input text-xs" />
        </div>
        <div>
          <label className="label" htmlFor={id("status")}>Estado</label>
          <select id={id("status")} name="status" className="input text-xs" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="pending">Pendiente de pago</option>
            <option value="paid">Ya pagada</option>
          </select>
        </div>
      </div>
      {status === "paid" && (
        <div className="sm:col-span-2">
          <label className="label" htmlFor={id("deposit")}>Ingreso que la cubre</label>
          <select id={id("deposit")} name="deposit_id" className="input text-xs" defaultValue="">
            <option value="">Ninguno (regístralo en «Saldo» si aún no está)</option>
            {deposits.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
          </select>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
        <ConfirmButton
          label="Emitir factura"
          className="btn-primary text-xs"
          pending={pending}
          disabled={!!blocked || !vat || concept.trim().length < 3}
          confirmLabel="Sí, emitir"
          effect={vat ? <>Emite a <strong>{orgName}</strong> una factura de <strong>{formatMoney(vat.total_cents)}</strong> ({formatMoney(vat.base_cents)} + {formatMoney(vat.vat_cents)} de IVA) con el siguiente número de la serie. No se puede borrar: solo anular.</> : null}
        />
        <span className="text-xs text-muted">El número (p. ej. 2026-R01) se asigna al emitirla.</span>
        {state.error && <FormMsg state={state} />}
      </div>
    </form>
  );
}

export function OrgInvoiceRowActions({ id, orgId, status, number, amountLabel, deposits, rectificativa = false, hasRectifications = false }: { id: string; orgId: string; status: string; number: string; amountLabel: string; deposits: DepositOption[]; rectificativa?: boolean; hasRectifications?: boolean }) {
  const [mode, setMode] = useState<"idle" | "pay" | "void">("idle");
  // Guardado bien: se vuelve a los botones normales (si no, al volver a «pendiente» saldría el formulario abierto).
  const [sState, sAction, sPending] = useActionState(async (prev: ActionState, fd: FormData) => {
    const r = await setOrgInvoiceStatus(prev, fd);
    if (r.ok) setMode("idle");
    return r;
  }, {} as ActionState);
  const [vState, vAction, vPending] = useActionState(async (prev: ActionState, fd: FormData) => {
    const r = await voidOrgInvoice(prev, fd);
    if (r.ok) setMode("idle");
    return r;
  }, {} as ActionState);
  const uid = useId();
  if (status === "void") return null;
  return (
    <span className="flex flex-wrap items-center gap-1">
      {rectificativa ? null : status === "paid" ? (
        <form action={sAction}>
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="org_id" value={orgId} />
          <button name="status" value="pending" className="btn-ghost px-2 text-xs" disabled={sPending}>Marcar pendiente</button>
        </form>
      ) : mode === "pay" ? (
        <form action={sAction} className="flex flex-wrap items-center gap-1">
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="org_id" value={orgId} />
          <label className="sr-only" htmlFor={`${uid}-dep`}>Ingreso que la cubre</label>
          <select id={`${uid}-dep`} name="deposit_id" className="input max-w-56 text-xs" defaultValue="">
            <option value="">Sin enlazar a un ingreso</option>
            {deposits.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
          </select>
          <ConfirmButton label="Pagada" name="status" value="paid" className="btn-secondary px-2 text-xs" pending={sPending} confirmLabel="Sí, está pagada" effect={<>Marca la factura {number} ({amountLabel}) como cobrada.</>} />
          <button type="button" className="btn-ghost px-2 text-xs" onClick={() => setMode("idle")}>No</button>
        </form>
      ) : (
        <button type="button" className="btn-ghost px-2 text-xs" onClick={() => setMode("pay")}>Marcar pagada</button>
      )}
      {mode === "void" ? (
        <form action={vAction} className="flex flex-wrap items-center gap-1">
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="org_id" value={orgId} />
          <label className="sr-only" htmlFor={`${uid}-reason`}>Motivo de la anulación</label>
          <input id={`${uid}-reason`} name="reason" className="input text-xs" placeholder="Motivo de la anulación" required minLength={3} />
          <ConfirmButton label="Anular" danger className="btn-secondary px-2 text-xs" pending={vPending} confirmLabel="Sí, anular" effect={<>La factura {number} queda anulada (no se borra). Si hace falta, emite una rectificativa.</>} />
          <button type="button" className="btn-ghost px-2 text-xs" onClick={() => setMode("idle")}>No</button>
        </form>
      ) : (
        mode === "idle" && !hasRectifications && <button type="button" className="btn-ghost px-2 text-xs text-danger" onClick={() => setMode("void")}>Anular</button>
      )}
      <FormMsg state={sState.error || sState.info ? sState : vState} okText="" className="w-full" />
    </span>
  );
}

/**
 * Factura rectificativa de una factura (total o parcial): importes en negativo, serie propia (2026-RT01…) y el motivo.
 * `remainingCents`: lo que queda por rectificar (el total menos las rectificativas que ya tiene).
 */
export function OrgInvoiceRectify({ id, orgId, orgName, number, remainingCents, vatPct }: { id: string; orgId: string; orgName: string; number: string; remainingCents: number; vatPct: number }) {
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState<{ info: string; id?: string } | null>(null);
  const [state, action, pending] = useActionState(async (prev: ActionState, fd: FormData) => {
    const r = await rectifyOrgInvoice(prev, fd);
    if (r.ok) {
      setSaved({ info: r.info ?? "Rectificativa emitida.", id: r.id });
      setOpen(false);
    }
    return r;
  }, {} as ActionState);
  const [mode, setMode] = useState<"full" | "partial">("full");
  const [total, setTotal] = useState("");
  const [reason, setReason] = useState("");
  const uid = useId();
  const fid = (n: string) => `${uid}-${n}`;
  const cents = mode === "full" ? remainingCents : eurosToCents(total);
  const vat = cents != null && cents > 0 && cents <= remainingCents ? computeVat(baseFromTotal(cents, vatPct), vatPct) : null;
  if (saved && !open)
    return (
      <p role="status" className="w-full text-xs text-ok">
        {saved.info} {saved.id && <a href={`/app/admin/dinero/facturas/pdf?id=${saved.id}`} target="_blank" rel="noreferrer" className="text-brand hover:underline">Ver PDF</a>}
      </p>
    );
  if (!open || remainingCents <= 0)
    return remainingCents > 0 ? <button type="button" className="btn-ghost px-2 text-xs" onClick={() => setOpen(true)}>Rectificar</button> : null;
  return (
    <form onSubmit={keepOnSubmit(action)} className="mt-1 grid w-full grid-cols-1 gap-2 rounded-lg border border-border p-3 sm:grid-cols-2">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="org_id" value={orgId} />
      <p className="text-xs font-semibold sm:col-span-2">Rectificar la factura {number} <span className="font-normal text-muted">· quedan {formatMoney(remainingCents)} por rectificar</span></p>
      <div className="sm:col-span-2">
        <label className="label" htmlFor={fid("reason")}>Motivo</label>
        <input id={fid("reason")} name="reason" className="input text-xs" placeholder="Baja de la organización: se devuelve lo no consumido" required minLength={3} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} {...fieldA11y(state, "reason")} />
        <FieldError state={state} name="reason" />
      </div>
      <div>
        <label className="label" htmlFor={fid("mode")}>Qué se rectifica</label>
        <select id={fid("mode")} name="mode" className="input text-xs" value={mode} onChange={(e) => setMode(e.target.value === "partial" ? "partial" : "full")}>
          <option value="full">Todo lo que queda ({formatMoney(remainingCents)})</option>
          <option value="partial">Una parte (total con IVA)</option>
        </select>
        {mode === "partial" && (
          <>
            <label className="label mt-2" htmlFor={fid("total")}>Importe a devolver, IVA incluido (€)</label>
            <input id={fid("total")} name="total_eur" inputMode="decimal" className="input text-xs" placeholder="500,00" required value={total} onChange={(e) => setTotal(e.target.value)} {...fieldA11y(state, "total_eur")} />
            <FieldError state={state} name="total_eur" />
          </>
        )}
      </div>
      <div className="text-xs">
        <label className="label" htmlFor={fid("date")}>Fecha de emisión</label>
        <input id={fid("date")} name="issued_at" type="date" className="input text-xs" />
        <p className="py-2">{vat ? <>Base −{formatMoney(vat.base_cents)} · IVA −{formatMoney(vat.vat_cents)} · <strong>Total −{formatMoney(vat.total_cents)}</strong></> : <span className="text-muted">Escribe un importe de hasta {formatMoney(remainingCents)}.</span>}</p>
      </div>
      <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
        <ConfirmButton
          label="Emitir rectificativa"
          className="btn-primary text-xs"
          pending={pending}
          disabled={!vat || reason.trim().length < 3}
          confirmLabel="Sí, emitir"
          effect={vat ? <>Emite a <strong>{orgName}</strong> una factura rectificativa de <strong>−{formatMoney(vat.total_cents)}</strong> sobre la {number}, con el siguiente número de la serie RT. No se puede borrar. La devolución del dinero regístrala aparte en «Saldo».</> : null}
        />
        <button type="button" className="btn-ghost text-xs" onClick={() => setOpen(false)}>Cancelar</button>
        {state.error && <FormMsg state={state} />}
      </div>
    </form>
  );
}

/**
 * Emitir (o subir) una factura desde Dinero → Facturas: primero se elige la organización; al elegirla se cargan sus
 * ingresos (para enlazar la factura si ya está pagada) y lo que falte para poder emitir.
 */
export function InvoiceIssuePicker({ orgs }: { orgs: { id: string; name: string }[] }) {
  const [orgId, setOrgId] = useState("");
  const [ctx, setCtx] = useState<{ orgId: string; deposits: DepositOption[]; blocked: string | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const uid = useId();
  const choose = async (id: string) => {
    setOrgId(id);
    setCtx(null);
    setError(null);
    if (!id) return;
    setLoading(true);
    const r = await orgInvoiceContext(id).catch(() => ({ ok: false as const, error: "No se ha podido cargar la organización." }));
    setLoading(false);
    if (r.ok) setCtx({ orgId: id, deposits: r.deposits, blocked: r.blocked });
    else setError(r.error);
  };
  const org = orgs.find((o) => o.id === orgId);
  return (
    <div>
      <label className="label" htmlFor={`${uid}-org`}>Organización</label>
      <select id={`${uid}-org`} className="input mb-3 max-w-md" value={orgId} onChange={(e) => void choose(e.target.value)}>
        <option value="">Elige la organización…</option>
        {orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
      </select>
      {loading && <p className="text-xs text-muted">Cargando…</p>}
      {error && <p role="alert" className="text-xs text-danger">{error}</p>}
      {ctx && org && ctx.orgId === orgId && (
        <div key={orgId}>
          <OrgInvoiceIssue orgId={org.id} orgName={org.name} deposits={ctx.deposits} blocked={ctx.blocked} />
          <details className="mt-4 border-t border-border pt-3">
            <summary className="cursor-pointer text-sm font-semibold">Subir una factura emitida fuera (PDF)</summary>
            <div className="mt-3"><OrgInvoiceUpload orgId={org.id} deposits={ctx.deposits} /></div>
          </details>
        </div>
      )}
    </div>
  );
}
