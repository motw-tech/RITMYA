"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { ConfirmButton } from "@/components/app/ConfirmButton";
import { ForceDeleteNotice } from "@/components/app/ForceDeleteNotice";
import { deleteCreator } from "./actions";

/** Dar de baja a un creador, con confirmación (en las tablas, en una capa flotante para no descuadrar la fila). */
export function DeleteCreatorButton({ id, name, redirectTo, small }: { id: string; name: string; redirectTo?: string; small?: boolean }) {
  const [err, setErr] = useState<string | null>(null);
  // Algo pendiente (cobro en curso, saldo, campañas, equipo…): se explica y se pide una segunda confirmación.
  const [pendingText, setPendingText] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const run = (force = false) =>
    start(async () => {
      setErr(null);
      const r = await deleteCreator(id, force);
      if (!r.ok && r.confirm && r.force) return setPendingText(r.confirm);
      setPendingText(null);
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
      {pendingText && <ForceDeleteNotice text={pendingText} pending={pending} onForce={() => run(true)} onCancel={() => setPendingText(null)} />}
      {err && <span role="alert" className="text-xs text-danger">{err}</span>}
    </span>
  );
}
