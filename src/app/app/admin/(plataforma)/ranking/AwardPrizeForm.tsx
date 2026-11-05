"use client";
import { useActionState, useId, useState } from "react";
import type { ActionState } from "@/lib/action-state";
import { FormMsg, fieldA11y } from "@/components/app/FormMsg";
import { ConfirmButton } from "@/components/app/ConfirmButton";
import { formatMoney } from "@/lib/pricing";
import { awardRankingPrize } from "./actions";

/** «Entregar premio» (#346): importe sugerido por el texto del premio, editable, con confirmación. */
export function AwardPrizeForm({ quarter, position, creatorId, creatorName, prize, defaultEur }: { quarter: string; position: number; creatorId: string; creatorName: string; prize: string; defaultEur: number | null }) {
  const [state, action, pending] = useActionState(awardRankingPrize, {} as ActionState);
  const [eur, setEur] = useState(defaultEur != null ? String(defaultEur) : "");
  const uid = useId();
  const cents = Math.round((Number(eur.replace(",", ".")) || 0) * 100);
  // El texto lo pone la acción: «Premio entregado» solo si se ha abonado ya (no si queda pendiente de la doble aprobación).
  if (state.ok) return <FormMsg state={state} okText="" />;
  return (
    <form action={action} className="flex flex-wrap items-center gap-1">
      <input type="hidden" name="quarter" value={quarter} />
      <input type="hidden" name="position" value={position} />
      <input type="hidden" name="creator_id" value={creatorId} />
      <span className="w-full text-muted">{prize}</span>
      <label className="sr-only" htmlFor={`${uid}-eur`}>Importe del premio en euros</label>
      <input id={`${uid}-eur`} name="amount_eur" type="number" step="0.01" min="1" className="input max-w-24 text-xs" placeholder="€" value={eur} onChange={(e) => setEur(e.target.value)} {...fieldA11y(state, "amount_eur")} />
      <ConfirmButton label="Entregar premio" className="btn-primary px-3 text-xs" pending={pending} disabled={!cents} confirmLabel="Sí, entregar" effect={<>Abona un bonus de <strong>{formatMoney(cents)}</strong> a <strong>{creatorName}</strong> (puesto {position}), pagado por Viralizamos y disponible ya en su saldo.</>} />
      <FormMsg state={state} className="w-full" />
    </form>
  );
}
