"use client";
import { useActionState } from "react";
import { setReviewStatus, type AdminState } from "./creadores/actions";

/** Aprobar / pedir cambios desde la bandeja, sin entrar en la ficha. */
export function QuickReview({ creatorId }: { creatorId: string }) {
  const [state, action, pending] = useActionState(setReviewStatus, {} as AdminState);
  if (state.ok) return <span className="text-xs text-ok">Hecho. {state.info}</span>;
  return (
    <form action={action} className="flex flex-wrap items-center gap-1.5">
      <input type="hidden" name="id" value={creatorId} />
      <button name="status" value="approved" className="btn-primary px-3 text-xs" disabled={pending}>{pending ? "…" : "Aprobar"}</button>
      <input name="note" className="input max-w-44 text-xs" placeholder="Qué debe cambiar" />
      <button name="status" value="rejected" className="btn-secondary px-3 text-xs" disabled={pending}>Pedir cambios</button>
      {state.error && <span className="text-xs text-danger">{state.error}</span>}
    </form>
  );
}
