"use client";
import { useActionState, useEffect, useRef, useState } from "react";
import { FieldError, FormMsg } from "@/components/app/FormMsg";
import { ConfirmButton } from "@/components/app/ConfirmButton";
import { formatMoney } from "@/lib/pricing";
import { formatDateEs } from "@/lib/dates";
import type { ActionState } from "@/lib/action-state";
import { addPendingDeal, deletePendingDeal, updatePendingDeal } from "./pending-actions";

export interface PendingDeal {
  id: string;
  name: string;
  song: string | null;
  budget_cents: number | null;
  notes: string | null;
  created_at: string;
}

const eur = (cents: number | null) => (cents == null ? "" : String(cents / 100).replace(".", ","));

/** Campos del acuerdo (añadir y editar). */
function Fields({ d, state }: { d?: PendingDeal; state: ActionState }) {
  return (
    <div className="grid gap-2 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,1.2fr)_8rem]">
      <div>
        <label className="sr-only" htmlFor={`name-${d?.id ?? "new"}`}>Nombre</label>
        <input id={`name-${d?.id ?? "new"}`} name="name" className="input text-sm" placeholder="Nombre (artista, sello…)" defaultValue={d?.name ?? ""} required maxLength={200} />
        <FieldError state={state} name="name" />
      </div>
      <div>
        <label className="sr-only" htmlFor={`song-${d?.id ?? "new"}`}>Canción</label>
        <input id={`song-${d?.id ?? "new"}`} name="song" className="input text-sm" placeholder="Canción" defaultValue={d?.song ?? ""} maxLength={200} />
      </div>
      <div>
        <label className="sr-only" htmlFor={`budget-${d?.id ?? "new"}`}>Presupuesto (€)</label>
        <input id={`budget-${d?.id ?? "new"}`} name="budget" className="input text-sm" inputMode="decimal" placeholder="Presu (€)" defaultValue={eur(d?.budget_cents ?? null)} />
        <FieldError state={state} name="budget" />
      </div>
      <div className="sm:col-span-3">
        <label className="sr-only" htmlFor={`notes-${d?.id ?? "new"}`}>Notas</label>
        <input id={`notes-${d?.id ?? "new"}`} name="notes" className="input text-sm" placeholder="Notas (opcional): quién lo cerró, qué falta…" defaultValue={d?.notes ?? ""} maxLength={2000} />
      </div>
    </div>
  );
}

function AddForm() {
  const [state, action, pending] = useActionState(addPendingDeal, {} as ActionState);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.ok) form.current?.reset();
  }, [state]);
  return (
    <form ref={form} action={action} className="card space-y-2">
      <p className="text-sm font-semibold">Añadir acuerdo cerrado</p>
      <Fields state={state} />
      <div className="flex items-center gap-3">
        <button className="btn-primary text-sm" disabled={pending}>{pending ? "Guardando…" : "Añadir"}</button>
        <FormMsg state={state} okText="Añadido." />
      </div>
    </form>
  );
}

function Row({ d }: { d: PendingDeal }) {
  const [editing, setEditing] = useState(false);
  const [state, action, pending] = useActionState(async (prev: ActionState, fd: FormData) => {
    const r = await updatePendingDeal(prev, fd);
    if (r.ok) setEditing(false);
    return r;
  }, {} as ActionState);
  const [delState, del, deleting] = useActionState(deletePendingDeal, {} as ActionState);
  if (editing) {
    return (
      <li className="py-3">
        <form action={action} className="space-y-2">
          <input type="hidden" name="id" value={d.id} />
          <Fields d={d} state={state} />
          <div className="flex items-center gap-2">
            <button className="btn-primary text-xs" disabled={pending}>{pending ? "Guardando…" : "Guardar"}</button>
            <button type="button" className="btn-ghost text-xs" onClick={() => setEditing(false)}>Cancelar</button>
            <FormMsg state={state} okText="" />
          </div>
        </form>
      </li>
    );
  }
  return (
    <li className="flex flex-wrap items-start gap-3 py-3">
      <div className="min-w-0 flex-1">
        <p className="font-medium">{d.name}{d.song ? <span className="font-normal text-muted"> · {d.song}</span> : null}</p>
        <p className="text-xs text-muted">{d.notes ? `${d.notes} · ` : ""}desde el {formatDateEs(d.created_at)}</p>
      </div>
      <p className="w-28 text-right font-semibold">{d.budget_cents != null ? formatMoney(d.budget_cents) : <span className="text-xs font-normal text-muted">Sin presupuesto</span>}</p>
      <div className="flex items-center gap-1">
        <button type="button" className="btn-ghost px-2 text-xs" onClick={() => setEditing(true)}>Editar</button>
        <form action={del}>
          <input type="hidden" name="id" value={d.id} />
          <ConfirmButton label="Quitar" className="btn-ghost px-2 text-xs text-muted hover:text-danger" pending={deleting} confirmLabel="Sí, quitar" effect={<>Quita <strong>{d.name}</strong> de la lista (ya dado de alta o descartado).</>} />
        </form>
      </div>
      {delState.error && <p role="alert" className="w-full text-xs text-danger">{delState.error}</p>}
    </li>
  );
}

/** Admin → Artistas → «Cerrados pendientes»: acuerdos cerrados en reunión que aún no están en la plataforma. */
export function PendingDeals({ deals }: { deals: PendingDeal[] }) {
  const total = deals.reduce((a, d) => a + (d.budget_cents ?? 0), 0);
  return (
    <div className="space-y-4">
      <AddForm />
      {deals.length ? (
        <div className="card">
          <div className="mb-1 flex items-baseline justify-between">
            <p className="text-sm font-semibold">{deals.length} pendiente{deals.length === 1 ? "" : "s"} de dar de alta</p>
            {total > 0 && <p className="text-xs text-muted">Total: <strong className="text-foreground">{formatMoney(total)}</strong></p>}
          </div>
          <ul className="divide-y divide-border">
            {deals.map((d) => <Row key={d.id} d={d} />)}
          </ul>
        </div>
      ) : (
        <p className="text-sm text-muted">No hay nada pendiente. Apunta aquí a quien hayáis cerrado en una reunión y aún no esté dado de alta.</p>
      )}
    </div>
  );
}
