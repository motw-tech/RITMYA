"use client";
import { useActionState } from "react";
import type { AccountStatus as AccStatus, CreatorAccount, ReviewStatus } from "@/lib/database.types";
import { markVerified, refreshMetrics, setAccountStatus, setReviewStatus, updateCreatorAdmin, type AdminState } from "../actions";

function Msg({ state }: { state: AdminState }) {
  if (state.error) return <p className="text-sm text-danger">{state.error}</p>;
  if (state.ok) return <p className="text-sm text-ok">Hecho.{state.info ? ` ${state.info}` : ""}</p>;
  return null;
}

function Review({ creatorId, status, note }: { creatorId: string; status: ReviewStatus; note: string }) {
  const [state, action, pending] = useActionState(setReviewStatus, {} as AdminState);
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="id" value={creatorId} />
      <div>
        <label className="label" htmlFor="note">Nota para el creador</label>
        <textarea id="note" name="note" className="input min-h-20" defaultValue={note} />
      </div>
      <div className="flex flex-wrap gap-2">
        <button name="status" value="approved" className="btn-primary" disabled={pending || status === "approved"}>Aprobar</button>
        <button name="status" value="rejected" className="btn-secondary" disabled={pending}>Pedir cambios / rechazar</button>
        <button name="status" value="pending" className="btn-ghost" disabled={pending}>Volver a pendiente</button>
        <button name="status" value="suspended" className="btn-ghost text-danger" disabled={pending}>Suspender perfil</button>
      </div>
      <Msg state={state} />
    </form>
  );
}

function Edit({ creatorId, suggestedEur, priceEur, rating, note }: { creatorId: string; suggestedEur: number | null; priceEur: number | null; rating: number | null; note: string }) {
  const [state, action, pending] = useActionState(updateCreatorAdmin, {} as AdminState);
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="id" value={creatorId} />
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label" htmlFor="suggested_eur">Sugerido (€)</label>
          <input id="suggested_eur" name="suggested_eur" type="number" className="input" defaultValue={suggestedEur ?? ""} min={0} />
        </div>
        <div>
          <label className="label" htmlFor="price_eur">Precio (€)</label>
          <input id="price_eur" name="price_eur" type="number" className="input" defaultValue={priceEur ?? ""} min={0} />
        </div>
      </div>
      <div>
        <label className="label" htmlFor="internal_rating">Valoración interna (1–5)</label>
        <select id="internal_rating" name="internal_rating" className="input" defaultValue={rating ?? ""}>
          <option value="">—</option>
          {[1, 2, 3, 4, 5].map((n) => (<option key={n} value={n}>{n}</option>))}
        </select>
      </div>
      <div>
        <label className="label" htmlFor="internal_note">Nota interna</label>
        <textarea id="internal_note" name="internal_note" className="input min-h-20" defaultValue={note} />
      </div>
      <button className="btn-secondary" disabled={pending}>{pending ? "Guardando…" : "Guardar"}</button>
      <Msg state={state} />
    </form>
  );
}

function AccountActions({ creatorId, account, scrapingEnabled }: { creatorId: string; account: CreatorAccount; scrapingEnabled: boolean }) {
  const [rState, rAction, rPending] = useActionState(refreshMetrics, {} as AdminState);
  const [vState, vAction, vPending] = useActionState(markVerified, {} as AdminState);
  return (
    <div className="flex flex-wrap items-center gap-2">
      {scrapingEnabled && (
        <form action={rAction}>
          <input type="hidden" name="id" value={creatorId} />
          <input type="hidden" name="account_id" value={account.id} />
          <button className="btn-ghost text-xs" disabled={rPending}>{rPending ? "Leyendo…" : "Refrescar métricas"}</button>
        </form>
      )}
      <form action={vAction}>
        <input type="hidden" name="id" value={creatorId} />
        <input type="hidden" name="account_id" value={account.id} />
        <input type="hidden" name="verified" value={account.verified ? "0" : "1"} />
        <button className="btn-ghost text-xs" disabled={vPending}>{account.verified ? "Quitar verificado" : "Marcar verificado"}</button>
      </form>
      <Msg state={rState.error || rState.ok ? rState : vState} />
    </div>
  );
}

function AccountStatus({ creatorId, status }: { creatorId: string; status: AccStatus }) {
  const [state, action, pending] = useActionState(setAccountStatus, {} as AdminState);
  return (
    <form action={action} className="mt-3 space-y-2">
      <input type="hidden" name="id" value={creatorId} />
      {status === "active" ? (
        <>
          <input name="reason" className="input" placeholder="Motivo (lo verá el usuario)" />
          <button name="status" value="suspended" className="btn-secondary text-danger" disabled={pending}>Suspender cuenta</button>
        </>
      ) : (
        <button name="status" value="active" className="btn-secondary" disabled={pending}>Reactivar cuenta</button>
      )}
      <Msg state={state} />
    </form>
  );
}

export const CreatorAdminForms = { Review, Edit, AccountActions, AccountStatus };
