"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { ConfirmButton } from "@/components/app/ConfirmButton";
import { deleteCreator } from "./actions";

/** Dar de baja a un creador, con confirmación (en las tablas, en una capa flotante para no descuadrar la fila). */
export function DeleteCreatorButton({ id, name, redirectTo, small }: { id: string; name: string; redirectTo?: string; small?: boolean }) {
  const [err, setErr] = useState<string | null>(null);
  // Saldo sin cobrar: hay que confirmar el importe para seguir (#310).
  const [balance, setBalance] = useState<{ cents: number; text: string } | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const run = (confirmCents?: number) =>
    start(async () => {
      const r = await deleteCreator(id, confirmCents);
      if (!r.ok && r.confirm && r.balanceCents) return setBalance({ cents: r.balanceCents, text: r.confirm });
      setBalance(null);
      if (!r.ok) return setErr(r.error ?? "Error");
      if (redirectTo) router.push(redirectTo);
      else router.refresh();
    });
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <ConfirmButton
        label="Eliminar"
        danger
        popover={small}
        className={`btn-ghost ${small ? "px-2 text-xs" : ""}`}
        pending={pending}
        confirmLabel="Sí, dar de baja"
        effect={<>¿Dar de baja a <strong>{name}</strong>? Si no tiene pagos, se borra su cuenta; si los tiene, se anonimiza, se bloquea y se conserva su historial.</>}
        onConfirm={() => run()}
      />
      {balance && (
        <span role="alert" className="inline-flex flex-wrap items-center gap-1 text-xs text-warn">
          {balance.text}
          <button type="button" className="btn-ghost px-2 text-xs text-danger" disabled={pending} onClick={() => run(balance.cents)}>Dar de baja igualmente</button>
          <button type="button" className="btn-ghost px-2 text-xs" onClick={() => setBalance(null)}>Cancelar</button>
        </span>
      )}
      {err && <span role="alert" className="text-xs text-danger">{err}</span>}
    </span>
  );
}
