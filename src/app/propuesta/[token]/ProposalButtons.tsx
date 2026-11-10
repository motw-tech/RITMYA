"use client";
import { useState, useTransition } from "react";
import { acceptProposal } from "./actions";

export function PrintButton() {
  return (
    <button type="button" className="btn-secondary" onClick={() => window.print()}>
      Guardar en PDF
    </button>
  );
}

/** Aceptar la propuesta (dos pasos: el primer clic pide confirmación). */
export function AcceptButton({ token, total }: { token: string; total: string }) {
  const [armed, setArmed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const accept = () =>
    start(async () => {
      const r = await acceptProposal(token);
      if (r.error) setError(r.error);
    });
  return (
    <div>
      {armed ? (
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" className="btn-primary" onClick={accept} disabled={pending} autoFocus>{pending ? "Aceptando…" : `Sí, acepto (${total})`}</button>
          <button type="button" className="btn-ghost" onClick={() => setArmed(false)} disabled={pending}>Cancelar</button>
        </div>
      ) : (
        <button type="button" className="btn-primary" onClick={() => setArmed(true)}>Aceptar propuesta</button>
      )}
      <div role="status" aria-live="polite">{error && <p role="alert" className="mt-2 text-sm text-danger">{error}</p>}</div>
    </div>
  );
}
