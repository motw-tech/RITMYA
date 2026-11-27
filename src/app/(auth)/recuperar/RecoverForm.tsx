"use client";
import Link from "next/link";
import { useActionState, useState } from "react";
import { requestPasswordReset, type AuthState } from "../actions";
import { CARD } from "../card";
import { FormMessage } from "../ui";

export function RecoverForm({ notice }: { notice?: string }) {
  const [state, action, pending] = useActionState(requestPasswordReset, {} as AuthState);
  const [email, setEmail] = useState("");
  return (
    <div className={CARD}>
      <div className="au-head text-center">
        <h1 className="au-title font-display text-2xl font-extrabold uppercase tracking-tight">Recuperar contraseña</h1>
        <p className="mt-1 text-sm au-muted text-white/70">Te enviamos un enlace para crear una nueva.</p>
      </div>
      {notice && <p role="status" className="mt-4 au-note rounded-lg bg-white/10 px-3 py-2 text-sm text-white/80">{notice}</p>}
      <form action={action} className="mt-6 space-y-4">
        <div>
          <label className="au-label mb-1.5 block text-sm font-semibold" htmlFor="email">Correo electrónico</label>
          <input
            className="vz-auth-input"
            id="email"
            name="email"
            type="email"
            required
            autoComplete="username"
            inputMode="email"
            placeholder="tu@correo.com"
            maxLength={254}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            aria-invalid={!!state.error || undefined}
            aria-describedby={state.error ? "recover-error" : undefined}
          />
        </div>
        <FormMessage id="recover-error" error={state.error} info={state.info} />
        <button className="vz-auth-primary" disabled={pending}>
          {pending ? "Enviando…" : "Enviarme el enlace"}
        </button>
      </form>
      <p className="mt-6 text-center text-sm au-muted text-white/70">
        ¿Te has acordado?{" "}
        <Link href="/entrar" className="au-link font-semibold text-brand hover:underline">
          Entrar
        </Link>
      </p>
    </div>
  );
}
