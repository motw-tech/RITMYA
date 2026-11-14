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
export function AcceptButton({ token, total, askEmail = false }: { token: string; total: string; askEmail?: boolean }) {
  const [armed, setArmed] = useState(false);
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const accept = () =>
    start(async () => {
      const r = await acceptProposal(token, email);
      if (r.error) setError(r.error);
    });
  return (
    <div>
      {armed ? (
        <div className="flex flex-wrap items-center gap-3">
          {askEmail && (
            <label className="flex flex-col text-sm">
              <span className="mb-1 text-muted">Tu email (al que te enviamos la propuesta)</span>
              <input type="email" className="input" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" autoFocus />
            </label>
          )}
          <button type="button" className="btn-primary" onClick={accept} disabled={pending || (askEmail && !email.includes("@"))} autoFocus={!askEmail}>{pending ? "Aceptando…" : `Sí, acepto (${total})`}</button>
          <button type="button" className="btn-ghost" onClick={() => setArmed(false)} disabled={pending}>Cancelar</button>
        </div>
      ) : (
        <button type="button" className="btn-primary" onClick={() => setArmed(true)}>Aceptar propuesta</button>
      )}
      <div role="status" aria-live="polite">{error && <p role="alert" className="mt-2 text-sm text-danger">{error}</p>}</div>
    </div>
  );
}
