"use client";
import Link from "next/link";
import { useActionState, useEffect, useState } from "react";
import { resendConfirmation, verifyEmailLink, type AuthState } from "../../actions";
import { FormMessage } from "../../ui";

/** Botón de la página intermedia: el token se verifica aquí (POST), no al abrir el enlace. */
export function ConfirmLinkForm({ tokenHash, type, next, button }: { tokenHash: string; type: string; next: string; button: string }) {
  const [state, action, pending] = useActionState(verifyEmailLink, {} as AuthState);
  return (
    <form action={action} className="mt-5 space-y-3">
      <input type="hidden" name="token_hash" value={tokenHash} />
      <input type="hidden" name="type" value={type} />
      <input type="hidden" name="next" value={next} />
      <FormMessage error={state.error} />
      {state.error && type === "recovery" && (
        <p className="text-xs au-muted text-white/70">
          <Link href="/recuperar" className="au-muted underline hover:text-white">
            Pide otro enlace
          </Link>{" "}
          para crear una contraseña nueva.
        </p>
      )}
      {state.error && type !== "recovery" && (
        <p className="text-xs au-muted text-white/70">
          Puedes{" "}
          <Link href="/entrar" className="au-muted underline hover:text-white">
            entrar con tu email
          </Link>{" "}
          o pedir otro enlace a quien te lo envió.
        </p>
      )}
      <button className="vz-auth-primary" disabled={pending}>
        {pending ? "Entrando…" : button}
      </button>
    </form>
  );
}

const WAIT = 60;

/** Reenvío del email de confirmación con espera de 60 s entre envíos y respuesta neutra. */
export function ResendForm({ email: initial }: { email?: string }) {
  const [state, action, pending] = useActionState(resendConfirmation, {} as AuthState);
  const [email, setEmail] = useState(initial ?? "");
  const [left, setLeft] = useState(0);
  // La espera empieza solo cuando el reenvío ha salido bien (si falla, puede corregir el email y reintentar ya):
  // se ajusta al cambiar la respuesta, durante el render (sin efecto).
  const [answered, setAnswered] = useState(state);
  if (answered !== state) {
    setAnswered(state);
    if (state.info) setLeft(WAIT);
  }
  useEffect(() => {
    if (left <= 0) return;
    const t = setTimeout(() => setLeft((x) => x - 1), 1000);
    return () => clearTimeout(t);
  }, [left]);
  return (
    <form action={action} className="mt-4 space-y-3">
      <div>
        <label className="au-label mb-1.5 block text-sm font-semibold" htmlFor="resend-email">Correo electrónico</label>
        <input className="vz-auth-input" id="resend-email" name="email" type="email" required autoComplete="email" maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} />
      </div>
      <FormMessage error={state.error} info={state.info} />
      <button className="vz-auth-btn" disabled={pending || left > 0}>
        {pending ? "Enviando…" : left > 0 ? `Puedes reenviarlo en ${left} s` : "Reenviar el email"}
      </button>
    </form>
  );
}
