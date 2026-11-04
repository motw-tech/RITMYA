"use client";
import { useActionState, useState, useTransition } from "react";
import { addEarning, setEarningStatus, setLinkStatus, setPayoutStatus, signedPrivateUrl, type AdminState } from "./actions";

function Msg({ state }: { state: AdminState }) {
  if (state.error) return <p className="text-sm text-danger">{state.error}</p>;
  if (state.ok) return <p className="text-sm text-ok">Hecho.{state.info ? ` ${state.info}` : ""}</p>;
  return null;
}

/** Abre un archivo del bucket privado con una URL firmada. */
export function PrivateFileLink({ path, label = "Abrir" }: { path: string; label?: string }) {
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  return (
    <span>
      <button
        className="text-brand hover:underline disabled:opacity-50"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const url = await signedPrivateUrl(path);
            if (url) window.open(url, "_blank", "noopener");
            else setErr("No se pudo abrir");
          })
        }
      >
        {pending ? "Abriendo…" : label}
      </button>
      {err && <span className="ml-1 text-xs text-danger">{err}</span>}
    </span>
  );
}

/**
 * Botones válidos según el estado del cobro (#11): pedido → factura recibida / rechazar (pagar sin factura solo
 * con confirmación); factura recibida → pagar / pedir otra factura / rechazar. Pagado y rechazado son finales.
 */
export function PayoutActions({ id, status }: { id: string; status: string }) {
  const [state, action, pending] = useActionState(setPayoutStatus, {} as AdminState);
  if (status === "paid" || status === "rejected") return <Msg state={state} />;
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="id" value={id} />
      <input name="note" className="input max-w-56 text-xs" placeholder="Nota (la ve el creador)" />
      {status === "invoice_received" && <button name="status" value="paid" className="btn-primary text-xs" disabled={pending}>Marcar pagado</button>}
      {status === "invoice_received" && <button name="status" value="requested" className="btn-ghost text-xs" disabled={pending}>Pedir otra factura</button>}
      {status === "requested" && <button name="status" value="invoice_received" className="btn-secondary text-xs" disabled={pending}>Factura recibida por email</button>}
      <button name="status" value="rejected" className="btn-secondary text-xs text-danger" disabled={pending}>Rechazar</button>
      {state.confirm && status === "requested" && (
        <span className="flex w-full flex-wrap items-center gap-2 text-xs">
          <span className="text-warn">{state.confirm}</span>
          <input type="hidden" name="without_invoice" value="1" />
          <button name="status" value="paid" className="btn-primary text-xs" disabled={pending}>Sí, pagar sin factura</button>
        </span>
      )}
      {status === "requested" && !state.confirm && <button name="status" value="paid" className="btn-ghost text-xs" disabled={pending}>Pagar sin factura…</button>}
      {!state.confirm && <Msg state={state} />}
    </form>
  );
}

type CampaignOption = { id: string; name: string };

/** Bonus o ajuste manual (#161): un bonus de campaña lo paga la organización (cargo) o Viralizamos. */
export function AddEarningForm({ creatorId, creators, campaigns }: { creatorId: string; creators?: { id: string; name: string }[]; campaigns: CampaignOption[] }) {
  const [state, action, pending] = useActionState(addEarning, {} as AdminState);
  const [kind, setKind] = useState("bonus");
  const [campaign, setCampaign] = useState("");
  return (
    <form action={action} className="grid gap-2 sm:grid-cols-6">
      {creators ? (
        <select name="creator_id" className="input text-xs sm:col-span-6" required defaultValue="">
          <option value="">Elige creador…</option>
          {creators.map((c) => (<option key={c.id} value={c.id}>{c.name}</option>))}
        </select>
      ) : (
        <input type="hidden" name="creator_id" value={creatorId} />
      )}
      <select name="kind" className="input text-xs" value={kind} onChange={(e) => setKind(e.target.value)}>
        <option value="bonus">Bonus por views</option>
        <option value="adjustment">Ajuste (+/−)</option>
      </select>
      <input name="amount_eur" type="number" step="0.01" className="input text-xs" placeholder="€" required />
      <select name="campaign_id" className="input text-xs sm:col-span-2" value={campaign} onChange={(e) => setCampaign(e.target.value)}>
        <option value="">Sin campaña</option>
        {campaigns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
      </select>
      <select name="status" className="input text-xs">
        <option value="available">Disponible ya</option>
        <option value="pending">Pendiente</option>
      </select>
      <button className="btn-primary text-xs" disabled={pending}>{pending ? "…" : "Añadir"}</button>
      {kind === "bonus" && campaign && (
        <select name="cost_bearer" className="input text-xs sm:col-span-6" required defaultValue="">
          <option value="" disabled>¿Quién paga el bonus?</option>
          <option value="org">La organización (se le carga y descuenta de la bolsa)</option>
          <option value="viralizamos">Viralizamos (coste interno)</option>
        </select>
      )}
      <input name="sound" className="input text-xs" placeholder="Sound" />
      <input name="description" className="input text-xs sm:col-span-5" placeholder="Motivo (obligatorio en ajustes; lo ve el creador en sus movimientos)" />
      {state.confirm && (
        <div className="flex flex-wrap items-center gap-2 text-xs sm:col-span-6">
          <span className="text-warn">{state.confirm}</span>
          <input type="hidden" name="confirmed" value="1" />
          <button className="btn-primary text-xs" disabled={pending}>Sí, guardar</button>
        </div>
      )}
      <div className="sm:col-span-6"><Msg state={state} /></div>
    </form>
  );
}

/** Liberar, retener o cancelar (con motivo, que recibe el creador). Los movimientos en un cobro no se tocan (#160). */
export function EarningStatusButtons({ id, status, locked, linkedToVideo }: { id: string; status: string; locked: boolean; linkedToVideo?: boolean }) {
  const [state, action, pending] = useActionState(setEarningStatus, {} as AdminState);
  const [cancelling, setCancelling] = useState(false);
  if (locked) return <span className="text-xs text-muted">en cobro</span>;
  if (status === "paid" || status === "cancelled") return null;
  return (
    <form action={action} className="flex flex-wrap items-center justify-end gap-1">
      <input type="hidden" name="id" value={id} />
      {cancelling ? (
        <>
          <input name="reason" className="input max-w-52 text-xs" placeholder={linkedToVideo ? "Motivo (se anula el vídeo y se devuelve el cargo)" : "Motivo (lo recibe el creador)"} required minLength={3} />
          <button name="status" value="cancelled" className="btn-secondary px-2 text-xs text-danger" disabled={pending}>Cancelar</button>
          <button type="button" className="btn-ghost px-2 text-xs" onClick={() => setCancelling(false)}>No</button>
        </>
      ) : (
        <>
          {status === "pending" && <button name="status" value="available" className="btn-ghost px-2 text-xs" disabled={pending}>Liberar</button>}
          {status === "available" && <button name="status" value="pending" className="btn-ghost px-2 text-xs" disabled={pending}>Retener</button>}
          <button type="button" className="btn-ghost px-2 text-xs text-danger" onClick={() => setCancelling(true)}>Cancelar…</button>
        </>
      )}
      {state.error && <span className="text-xs text-danger">{state.error}</span>}
      {state.ok && state.info && <span className="text-xs text-ok">{state.info}</span>}
    </form>
  );
}

export function LinkStatusButtons({ accountId, creatorId, status }: { accountId: string; creatorId: string; status: string }) {
  const [state, action, pending] = useActionState(setLinkStatus, {} as AdminState);
  return (
    <form action={action} className="flex flex-wrap items-center gap-1">
      <input type="hidden" name="account_id" value={accountId} />
      <input type="hidden" name="creator_id" value={creatorId} />
      {status !== "linked" && <button name="status" value="linked" className="btn-secondary text-xs" disabled={pending}>Marcar vinculada</button>}
      {status === "linked" && <button name="status" value="pending" className="btn-ghost text-xs" disabled={pending}>Quitar vinculación</button>}
      {status === "pending" && <button name="status" value="rejected" className="btn-ghost text-xs text-danger" disabled={pending}>Rechazar</button>}
      <Msg state={state} />
    </form>
  );
}
