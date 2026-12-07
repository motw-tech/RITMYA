"use client";
import { useActionState, useEffect, useId, useRef, useState, useTransition } from "react";
import type { ActionState } from "@/lib/action-state";
import { keepOnSubmit } from "@/lib/keep-form";
import { FieldError, FormMsg, fieldA11y } from "@/components/app/FormMsg";
import { ConfirmButton } from "@/components/app/ConfirmButton";
import { reviewStatusLabel } from "@/lib/admin-labels";
import { formatMoney } from "@/lib/pricing";
import type { ReviewStatus } from "@/lib/database.types";
import { createClient } from "@/lib/supabase/client";
import { addEarning, attachCreatorInvoice, decideMoneyApproval, prepareCreatorInvoice, returnPayout, searchCreators, setEarningStatus, setLinkStatus, setPayoutStatus, signedPrivateUrl } from "./actions";

/** Ritmya sube la factura de un creador a su cobro (la que mandó por email, p. ej.): queda como si la subiera él. */
export function CreatorInvoiceUpload({ payoutId, replacing = false }: { payoutId: string; replacing?: boolean }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [number, setNumber] = useState("");
  const [msg, setMsg] = useState<ActionState>({});
  const [pending, start] = useTransition();
  if (!open) {
    return (
      <span className="flex flex-col items-start gap-1">
        <button type="button" className="vz-text-btn text-xs text-subtle hover:text-white" onClick={() => setOpen(true)}>{replacing ? "Sustituir la factura en su nombre" : "Subir la factura en su nombre"}</button>
        <FormMsg state={msg} className="text-xs" />
      </span>
    );
  }
  return (
    <span className="flex flex-wrap items-center gap-2">
      <label className="sr-only" htmlFor={`${id}-file`}>Factura del creador</label>
      <input id={`${id}-file`} type="file" accept="application/pdf,image/jpeg,image/png" className="text-xs" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
      <label className="sr-only" htmlFor={`${id}-num`}>Número de factura</label>
      <input id={`${id}-num`} className="input max-w-36 text-xs" placeholder="Nº de factura" maxLength={60} value={number} onChange={(e) => setNumber(e.target.value)} />
      <button
        type="button"
        className="btn-primary text-xs"
        disabled={!file || pending}
        onClick={() =>
          start(async () => {
            if (!file) return;
            setMsg({});
            const prep = await prepareCreatorInvoice(payoutId, { size: file.size, type: file.type });
            if (!prep.ok) return setMsg({ error: prep.error });
            const { error } = await createClient().storage.from("privado").uploadToSignedUrl(prep.path, prep.token, file, { contentType: file.type });
            if (error) return setMsg({ error: "No se ha podido subir la factura. Inténtalo de nuevo." });
            const r = await attachCreatorInvoice(payoutId, prep.path, number);
            setMsg(r);
            if (r.ok) {
              setFile(null);
              setNumber("");
              setOpen(false);
            }
          })
        }
      >
        {pending ? "Subiendo…" : "Adjuntar factura"}
      </button>
      <button type="button" className="btn-ghost text-xs" disabled={pending} onClick={() => setOpen(false)}>Cancelar</button>
      <FormMsg state={msg} className="w-full text-xs" />
    </span>
  );
}

/** Abre un archivo del bucket privado con una URL firmada (la consulta queda registrada). */
export function PrivateFileLink({ path, label = "Abrir" }: { path: string; label?: string }) {
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  return (
    <span>
      <button
        type="button"
        className="text-brand hover:underline disabled:opacity-50"
        disabled={pending}
        onClick={() => {
          // La pestaña se abre en el mismo clic (Safari bloquea las que se abren después de esperar al servidor) y se
          // le pone la URL firmada cuando llega; después se corta el opener (antes, Chromium ya no deja navegarla).
          setErr(null);
          const win = window.open("", "_blank");
          start(async () => {
            const url = await signedPrivateUrl(path);
            if (url && win) {
              win.location.href = url;
              win.opener = null;
            }
            else if (url) window.location.href = url;
            else {
              win?.close();
              setErr("No se pudo abrir");
            }
          });
        }}
      >
        {pending ? "Abriendo…" : label}
      </button>
      {err && <span role="alert" className="ml-1 text-xs text-danger">{err}</span>}
    </span>
  );
}

/**
 * Botones válidos según el estado del cobro (#11): pedido → factura recibida / rechazar (pagar sin factura solo
 * con confirmación); factura recibida → pagar / pedir otra factura / rechazar. Pagar y rechazar piden
 * confirmación con el importe neto y el destinatario (#186). Un cobro en una remesa enviada al banco no se toca y
 * uno con transferencia de Adyen solo se marca como pagado (#295).
 */
export function PayoutActions({ id, status, netLabel, creatorName, batch = null, transfer = null, canPay = true, paypal = null }: { id: string; status: string; netLabel: string; creatorName: string; batch?: string | null; transfer?: string | null; /** «Pagar cobros»: pagar, rechazar y marcar devuelta. */ canPay?: boolean; /** Email de PayPal si el cobro es de un particular. */ paypal?: string | null }) {
  const [state, action, pending] = useActionState(setPayoutStatus, {} as ActionState);
  const noteId = useId();
  if (status === "paid") return state.ok ? <FormMsg state={state} /> : canPay ? <PayoutReturnForm id={id} netLabel={netLabel} creatorName={creatorName} /> : null;
  if (status === "rejected") return <FormMsg state={state} />;
  if (batch) return <p className="max-w-64 text-xs text-muted">En la remesa SEPA {batch}: se marca como pagado al confirmar la remesa.</p>;
  if (transfer?.startsWith("pending:")) return <p className="max-w-64 text-xs text-muted">Se está iniciando la transferencia con Adyen. Recarga en unos minutos.</p>;
  if (transfer) {
    if (!canPay) return <p className="max-w-64 text-xs text-muted">Transferencia Adyen {transfer}. Solo puedes consultar: no tienes el permiso «Pagar cobros».</p>;
    return (
      <form action={action} className="flex flex-wrap items-center gap-2" noValidate>
        <input type="hidden" name="id" value={id} />
        <span className="text-xs text-muted">Transferencia Adyen {transfer}</span>
        <ConfirmButton label="Marcar pagado" name="status" value="paid" className="btn-primary text-xs" popover pending={pending} confirmLabel="Sí, Adyen la ha confirmado" effect={<>Registra el pago de <strong>{netLabel}</strong> netos a <strong>{creatorName}</strong> con la transferencia {transfer} y le avisa por correo. No se puede deshacer.</>} />
        <FormMsg state={state} className="w-full" />
      </form>
    );
  }
  // Todas las acciones del cobro exigen «Pagar cobros» (setPayoutStatus): sin él no se ofrece ninguna.
  if (!canPay) return <p className="max-w-64 text-xs text-muted">Solo puedes consultar: gestionar el cobro exige el permiso «Pagar cobros».</p>;
  return (
    // Acotado: en la fila del cobro esta es la columna «auto» y un texto largo no debe aplastar los datos del cobro.
    <form action={action} className="flex flex-wrap items-center gap-2 md:max-w-md" noValidate>
      <input type="hidden" name="id" value={id} />
      <label className="sr-only" htmlFor={noteId}>Nota para {creatorName}</label>
      <input id={noteId} name="note" className="input max-w-56 text-xs" placeholder={status === "invoice_received" ? "Nota (la ve el creador; obligatoria para pedir otra factura o rechazar)" : "Nota (la ve el creador)"} maxLength={300} {...fieldA11y(state, "note")} />
      {status === "invoice_received" && <ConfirmButton label="Marcar pagado" name="status" value="paid" className="btn-primary text-xs" popover pending={pending} confirmLabel="Sí, ya está transferido" effect={<>Registra el pago de <strong>{netLabel}</strong> netos a <strong>{creatorName}</strong> y le avisa por correo. No se puede deshacer.</>} />}
      {status === "invoice_received" && <ConfirmButton label="Pedir otra factura" name="status" value="requested" className="btn-ghost text-xs" popover pending={pending} confirmLabel="Sí, pedir otra" effect={<>La factura actual sale del cobro y <strong>{creatorName}</strong> recibe un correo con la nota (obligatoria) para subir otra.</>} />}
      {paypal && status === "requested" && (
        <>
          <label className="sr-only" htmlFor={`${noteId}-ref`}>Referencia de PayPal</label>
          <input id={`${noteId}-ref`} name="reference" className="input max-w-44 text-xs" placeholder="Referencia de PayPal" maxLength={120} {...fieldA11y(state, "reference")} />
          <ConfirmButton label="Marcar pagado por PayPal" name="status" value="paid" className="btn-primary text-xs" popover pending={pending} confirmLabel="Sí, ya está enviado" effect={<>Registra el pago de <strong>{netLabel}</strong> por PayPal a <strong className="break-all">{paypal}</strong> con la referencia escrita y avisa a {creatorName} por correo. No se puede deshacer.</>} />
        </>
      )}
      {!paypal && status === "requested" && <button name="status" value="invoice_received" className="btn-secondary text-xs" disabled={pending}>Factura recibida por email</button>}
      <ConfirmButton label="Rechazar" name="status" value="rejected" danger className="btn-secondary text-xs" popover pending={pending} confirmLabel="Sí, rechazar" effect={<>Rechaza el cobro de {netLabel} de {creatorName}: su saldo vuelve a estar disponible y recibe la nota como motivo (obligatoria).</>} />
      {/* También con la factura recibida por email (sin archivo): el servidor pide confirmar el pago sin factura y, sin este
          bloque, «Marcar pagado» no enseñaba nada (pruebas del 01/12/2026). */}
      {state.confirm && (status === "requested" || status === "invoice_received") && (
        <span className="flex w-full flex-wrap items-center gap-2 text-xs">
          <span className="text-warn">{state.confirm}</span>
          <input type="hidden" name="without_invoice" value="1" />
          <button name="status" value="paid" className="btn-primary text-xs" disabled={pending}>Sí, pagar {netLabel} sin factura</button>
        </span>
      )}
      {!paypal && status === "requested" && !state.confirm && <button name="status" value="paid" className="btn-ghost text-xs" disabled={pending}>Pagar sin factura…</button>}
      {!state.confirm && <FormMsg state={state} className="w-full" />}
    </form>
  );
}

/**
 * Transferencia devuelta (E3): el banco o Adyen ha devuelto el pago de un cobro ya pagado. El cobro vuelve a estar
 * pendiente de pago con los mismos movimientos y el creador recibe el motivo.
 */
function PayoutReturnForm({ id, netLabel, creatorName }: { id: string; netLabel: string; creatorName: string }) {
  const [state, action, pending] = useActionState(returnPayout, {} as ActionState);
  const [open, setOpen] = useState(false);
  const reasonId = useId();
  if (state.ok) return <FormMsg state={state} />;
  if (!open) return <button type="button" className="btn-ghost text-xs text-danger" onClick={() => setOpen(true)}>Transferencia devuelta…</button>;
  return (
    <form action={action} className="flex flex-wrap items-center gap-2" noValidate>
      <input type="hidden" name="id" value={id} />
      <label className="sr-only" htmlFor={reasonId}>Qué ha pasado con la transferencia</label>
      <input id={reasonId} name="reason" className="input max-w-56 text-xs" placeholder="Qué ha pasado (lo recibe el creador)" maxLength={300} {...fieldA11y(state, "reason")} />
      <ConfirmButton label="Marcar devuelta" danger className="btn-secondary text-xs" popover pending={pending} confirmLabel="Sí, el banco la ha devuelto" effect={<>El cobro de <strong>{netLabel}</strong> de <strong>{creatorName}</strong> vuelve a estar pendiente de pago con sus movimientos (sin nueva comisión) y le avisamos por correo con el motivo.</>} />
      <button type="button" className="btn-ghost text-xs" onClick={() => setOpen(false)}>No</button>
      <FormMsg state={state} className="w-full" />
    </form>
  );
}

type CampaignOption = { id: string; name: string };
type CreatorHit = { id: string; name: string; email: string; status: string };

/** Selector de creador con búsqueda (nombre, email o usuario), ordenado y con email y estado (#184). */
export function CreatorCombobox({ name = "creator_id", invalid }: { name?: string; invalid?: boolean }) {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<CreatorHit[]>([]);
  const [picked, setPicked] = useState<CreatorHit | null>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  const listId = useId();
  const inputId = useId();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const search = (value: string) => {
    setQ(value);
    setPicked(null);
    setOpen(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => start(async () => {
      try {
        setHits(await searchCreators(value));
        setErr(null);
        setActive(0);
      } catch (e) {
        setErr(e instanceof Error ? e.message : "No se pudo buscar");
      }
    }), 250);
  };
  const choose = (h: CreatorHit) => {
    setPicked(h);
    setQ(`${h.name} · ${h.email}`);
    setOpen(false);
  };
  return (
    <div className="relative">
      <label className="label" htmlFor={inputId}>Creador</label>
      <input
        id={inputId}
        className="input text-xs"
        role="combobox"
        aria-expanded={open && hits.length > 0}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-invalid={invalid || undefined}
        aria-activedescendant={open && hits[active] ? `${listId}-${active}` : undefined}
        value={q}
        placeholder="Busca por nombre, email o @usuario…"
        onChange={(e) => search(e.target.value)}
        onFocus={() => { if (!hits.length) search(q); else setOpen(true); }}
        // Al salir del campo (clic fuera, Tab) se cierra la lista; elegir una opción no lo dispara (onMouseDown).
        onBlur={() => setOpen(false)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(a + 1, hits.length - 1)); }
          else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
          else if (e.key === "Enter" && open && hits[active]) { e.preventDefault(); choose(hits[active]); }
          else if (e.key === "Escape") setOpen(false);
        }}
        autoComplete="off"
      />
      <input type="hidden" name={name} value={picked?.id ?? ""} />
      {open && (
        <ul id={listId} role="listbox" onMouseDown={(e) => e.preventDefault()} className="absolute z-20 mt-1 max-h-64 w-full overflow-y-auto rounded-lg border border-border bg-surface text-xs shadow-lg">
          {pending && <li className="px-3 py-2 text-muted">Buscando…</li>}
          {!pending && !hits.length && <li className="px-3 py-2 text-muted">{err ?? "Sin resultados"}</li>}
          {hits.map((h, i) => (
            <li
              key={h.id}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              className={`cursor-pointer px-3 py-2 ${i === active ? "bg-brand-soft" : "hover:bg-foreground/5"}`}
              onMouseDown={(e) => { e.preventDefault(); choose(h); }}
            >
              <span className="font-medium">{h.name}</span> <span className="text-muted">· {h.email} · {reviewStatusLabel[h.status as ReviewStatus] ?? h.status}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Bonus o ajuste manual (#161): un bonus de campaña lo paga la organización (cargo) o Ritmya. */
export function AddEarningForm({ creatorId, creatorName, campaigns }: { creatorId?: string; creatorName?: string; campaigns: CampaignOption[] }) {
  // Mismo request_id para todos los envíos de este movimiento (doble clic, reintento, «Sí, guardar») hasta que se
  // guarda: un doble envío no crea dos bonus (#342).
  const requestId = useRef<string | null>(null);
  // keepOnSubmit: con un error o con «¿Seguro?» no se pierden estado, motivo, sound ni quién paga. Solo tras
  // guardarse se vacía (para no repetir el mismo bonus sin querer).
  const formRef = useRef<HTMLFormElement>(null);
  const [kind, setKind] = useState("bonus");
  const [campaign, setCampaign] = useState("");
  const [amount, setAmount] = useState("");
  const [state, action, pending] = useActionState(async (prev: ActionState, fd: FormData) => {
    requestId.current ??= globalThis.crypto?.randomUUID?.() ?? null;
    if (requestId.current) fd.set("request_id", requestId.current);
    const r = await addEarning(prev, fd);
    if (r.ok) {
      requestId.current = null;
      formRef.current?.reset();
      setKind("bonus");
      setCampaign("");
      setAmount("");
    }
    return r;
  }, {} as ActionState);
  const uid = useId();
  const id = (n: string) => `${uid}-${n}`;
  const cents = Math.round((Number(amount.replace(",", ".")) || 0) * 100);
  return (
    <form ref={formRef} onSubmit={keepOnSubmit(action)} className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-6">
      {creatorId ? <input type="hidden" name="creator_id" value={creatorId} /> : <div className="sm:col-span-2 lg:col-span-6"><CreatorCombobox invalid={!!state.fieldErrors?.creator_id} /><FieldError state={state} name="creator_id" /></div>}
      <div>
        <label className="label" htmlFor={id("kind")}>Tipo</label>
        <select id={id("kind")} name="kind" className="input text-xs" value={kind} onChange={(e) => setKind(e.target.value)}>
          <option value="bonus">Premio (abono manual)</option>
          <option value="adjustment">Ajuste (+/−)</option>
        </select>
      </div>
      <div>
        <label className="label" htmlFor={id("amount")}>Importe (€)</label>
        <input id={id("amount")} name="amount_eur" type="number" step="0.01" min="-10000" max="10000" className="input text-xs" placeholder="€" required value={amount} onChange={(e) => setAmount(e.target.value)} {...fieldA11y(state, "amount_eur")} />
      </div>
      <div className="lg:col-span-2">
        <label className="label" htmlFor={id("campaign")}>Campaña</label>
        <select id={id("campaign")} name="campaign_id" className="input text-xs" value={campaign} onChange={(e) => setCampaign(e.target.value)}>
          <option value="">Sin campaña</option>
          {campaigns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </div>
      <div>
        <label className="label" htmlFor={id("status")}>Estado</label>
        <select id={id("status")} name="status" className="input text-xs">
          <option value="available">Disponible ya</option>
          <option value="pending">Pendiente</option>
        </select>
      </div>
      {/* En tablet (2 columnas) el botón va al final, debajo del motivo; en pantalla ancha, al final de la primera fila. */}
      <div className="order-last self-end sm:col-span-2 lg:order-none lg:col-span-1">
        <ConfirmButton
          label="Añadir"
          className="btn-primary w-full text-xs"
          popover
          pending={pending}
          disabled={!cents}
          confirmLabel="Sí, añadir"
          effect={<>{cents < 0 ? "Retira" : "Añade"} <strong>{formatMoney(Math.abs(cents))}</strong>{creatorName ? <> a <strong>{creatorName}</strong></> : " al creador elegido"} ({kind === "bonus" ? "bonus" : "ajuste"}). Lo verá en sus movimientos.</>}
        />
      </div>
      {kind === "bonus" && campaign && (
        <div className="sm:col-span-2 lg:col-span-6">
          <label className="label" htmlFor={id("bearer")}>¿Quién paga el bonus?</label>
          <select id={id("bearer")} name="cost_bearer" className="input text-xs" required defaultValue="">
            <option value="" disabled>Elige…</option>
            <option value="org">La organización (se le carga y descuenta del presupuesto)</option>
            <option value="viralizamos">Ritmya (coste interno)</option>
          </select>
        </div>
      )}
      <div>
        <label className="label" htmlFor={id("sound")}>Sound</label>
        <input id={id("sound")} name="sound" className="input text-xs" maxLength={120} />
      </div>
      <div className="lg:col-span-5">
        <label className="label" htmlFor={id("description")}>Motivo {kind === "adjustment" ? "(obligatorio)" : "(opcional)"}</label>
        <input id={id("description")} name="description" className="input text-xs" placeholder="Lo ve el creador en sus movimientos" maxLength={300} {...fieldA11y(state, "description")} />
        <FieldError state={state} name="description" />
      </div>
      {state.confirm && (
        <div className="order-last flex flex-wrap items-center gap-2 text-xs sm:col-span-2 lg:order-none lg:col-span-6">
          <span className="text-warn">{state.confirm}</span>
          <button className="btn-primary text-xs" name="confirmed" value="1" disabled={pending}>Sí, guardar</button>
        </div>
      )}
      <FormMsg state={state} className="order-last sm:col-span-2 lg:order-none lg:col-span-6" />
    </form>
  );
}

/** Liberar, retener o cancelar (con motivo, que recibe el creador). Los movimientos en un cobro no se tocan (#160). */
export function EarningStatusButtons({ id, status, locked, linkedToVideo, amountLabel }: { id: string; status: string; locked: boolean; linkedToVideo?: boolean; amountLabel?: string }) {
  const [state, action, pending] = useActionState(setEarningStatus, {} as ActionState);
  const [cancelling, setCancelling] = useState(false);
  const reasonId = useId();
  if (locked) return <span className="text-xs text-muted">en cobro</span>;
  if (status === "paid" || status === "cancelled") return state.ok ? <FormMsg state={state} /> : null;
  return (
    <form action={action} className="flex flex-wrap items-center justify-end gap-1">
      <input type="hidden" name="id" value={id} />
      {cancelling ? (
        <>
          <label className="sr-only" htmlFor={reasonId}>Motivo de la cancelación</label>
          <input id={reasonId} name="reason" className="input max-w-52 text-xs" placeholder={linkedToVideo ? "Motivo (se anula el vídeo y se devuelve el cargo)" : "Motivo (lo recibe el creador)"} required minLength={3} maxLength={300} />
          <ConfirmButton label="Cancelar" name="status" value="cancelled" danger className="btn-secondary px-2 text-xs" pending={pending} confirmLabel="Sí, cancelar" effect={<>Cancela el movimiento de {amountLabel ?? "este importe"}{linkedToVideo ? ", anula el vídeo y devuelve el cargo a la organización" : ""}. El creador recibe el motivo.</>} />
          <button type="button" className="btn-ghost px-2 text-xs" onClick={() => setCancelling(false)}>No</button>
        </>
      ) : (
        <>
          {status === "pending" && <button name="status" value="available" className="btn-ghost px-2 text-xs" disabled={pending}>Liberar</button>}
          {status === "available" && <button name="status" value="pending" className="btn-ghost px-2 text-xs" disabled={pending}>Retener</button>}
          <button type="button" className="btn-ghost px-2 text-xs text-danger" onClick={() => setCancelling(true)}>Cancelar…</button>
        </>
      )}
      <FormMsg state={state} className="w-full text-right" okText="" />
    </form>
  );
}

/** Vincular, retirar o rechazar la vinculación de una cuenta (siempre avisa al creador) (#266). */
export function LinkStatusButtons({ accountId, status, handle }: { accountId: string; creatorId?: string; status: string; handle?: string }) {
  const [state, action, pending] = useActionState(setLinkStatus, {} as ActionState);
  const noteId = useId();
  return (
    <form action={action} className="flex flex-wrap items-center gap-1">
      <input type="hidden" name="account_id" value={accountId} />
      {/* «unlinked»: el creador la desvinculó; no se vuelve a marcar desde aquí (tiene que pedirlo él de nuevo). */}
      {status !== "linked" && status !== "unlinked" && <button name="status" value="linked" className="btn-secondary text-xs" disabled={pending}>Marcar vinculada</button>}
      {status !== "linked" && status !== "unlinked" && (
        <>
          <label className="sr-only" htmlFor={noteId}>Motivo del rechazo</label>
          <input id={noteId} name="note" className="input max-w-40 text-xs" placeholder="Motivo (obligatorio para rechazar)" maxLength={300} />
        </>
      )}
      {status === "linked" && <ConfirmButton label="Quitar vinculación" name="status" value="pending" className="btn-ghost text-xs" pending={pending} confirmLabel="Sí, quitar" effect={`@${handle ?? "la cuenta"} deja de estar vinculada y el creador tendrá que volver a vincularla. Recibe un correo.`} />}
      {status === "pending" && <ConfirmButton label="Rechazar" name="status" value="rejected" danger className="btn-ghost text-xs" pending={pending} confirmLabel="Sí, rechazar" effect={`Rechaza la vinculación de @${handle ?? "la cuenta"}. El creador recibe un correo con el motivo.`} />}
      <FormMsg state={state} />
    </form>
  );
}

/** Aprobar o rechazar una petición pendiente (de antes de quitar la doble aprobación); quien la pidió, retirarla (#319). */
export function ApprovalActions({ id, mine, summary }: { id: string; mine: boolean; summary: string }) {
  const [state, action, pending] = useActionState(decideMoneyApproval, {} as ActionState);
  if (state.ok) return <FormMsg state={state} okText="" />;
  if (mine) {
    return (
      <form action={action} className="flex flex-wrap items-center gap-1">
        <input type="hidden" name="id" value={id} />
        <span className="text-xs text-muted">La pediste tú: tiene que aprobarla otra persona.</span>
        <ConfirmButton label="Retirar" name="decision" value="cancel" className="btn-ghost px-2 text-xs" pending={pending} confirmLabel="Sí, retirar" effect="La petición se anula y no se mueve dinero." />
        <FormMsg state={state} className="w-full" />
      </form>
    );
  }
  return (
    <form action={action} className="flex flex-wrap items-center gap-1">
      <input type="hidden" name="id" value={id} />
      <ConfirmButton label="Aprobar" name="decision" value="approve" className="btn-primary px-3 text-xs" pending={pending} confirmLabel="Sí, aprobar y ejecutar" effect={<>Se ejecuta ahora: {summary}.</>} />
      <ConfirmButton label="Rechazar" name="decision" value="reject" danger className="btn-ghost px-2 text-xs" pending={pending} confirmLabel="Sí, rechazar" effect="No se mueve dinero." />
      <FormMsg state={state} className="w-full" />
    </form>
  );
}
