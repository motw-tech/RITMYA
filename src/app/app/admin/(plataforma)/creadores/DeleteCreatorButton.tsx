"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { deleteCreator } from "./actions";

export function DeleteCreatorButton({ id, name, redirectTo, small }: { id: string; name: string; redirectTo?: string; small?: boolean }) {
  const [confirm, setConfirm] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  if (!confirm) {
    return (
      <button type="button" className={`btn-ghost text-danger ${small ? "px-2 text-xs" : ""}`} onClick={() => setConfirm(true)}>
        Eliminar
      </button>
    );
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <span className={`${small ? "text-xs" : "text-sm"} text-danger`}>¿Dar de baja a {name}? Si tiene pagos, se anonimiza y se conserva su historial.</span>
      <button
        type="button"
        className={`rounded-full bg-danger px-3 py-1 font-semibold text-white ${small ? "text-xs" : "text-sm"}`}
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await deleteCreator(id);
            if (!r.ok) return setErr(r.error ?? "Error");
            if (redirectTo) router.push(redirectTo);
            else router.refresh();
          })
        }
      >
        {pending ? "Borrando…" : "Sí, borrar"}
      </button>
      <button type="button" className={`btn-ghost ${small ? "px-2 text-xs" : ""}`} onClick={() => setConfirm(false)}>No</button>
      {err && <span className="text-xs text-danger">{err}</span>}
    </span>
  );
}
