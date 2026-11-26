"use client";
import { useActionState, useState } from "react";
import { setNewPassword, type AuthState } from "../../actions";
import { CARD } from "../../card";
import { FormMessage, PasswordField, PasswordRulesList } from "../../ui";
import { passwordOk } from "@/lib/password";

export function NewPasswordForm({ email }: { email: string }) {
  const [state, action, pending] = useActionState(setNewPassword, {} as AuthState);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const mismatch = confirm.length > 0 && password !== confirm;
  return (
    <div className={CARD}>
      <div className="au-head text-center">
        <h1 className="au-title font-display text-2xl font-extrabold uppercase tracking-tight">Nueva contraseña</h1>
        <p className="mt-1 text-sm au-muted text-white/70">Elige una contraseña nueva para tu cuenta.</p>
      </div>
      <form action={action} className="mt-6 space-y-4">
        {/* Para que el gestor de contraseñas guarde la nueva con el email correcto. */}
        <label className="sr-only" htmlFor="np-username">Correo electrónico</label>
        <input id="np-username" className="sr-only" type="email" name="username" autoComplete="username" value={email} readOnly tabIndex={-1} />
        <div>
          <PasswordField id="password" name="password" label="Contraseña nueva" value={password} onChange={setPassword} autoComplete="new-password" invalid={password.length > 0 && !passwordOk(password)} describedBy="np-rules" autoFocus />
          <PasswordRulesList id="np-rules" value={password} />
        </div>
        <div>
          <PasswordField id="confirm" name="confirm" label="Repítela" value={confirm} onChange={setConfirm} autoComplete="new-password" invalid={mismatch} describedBy={mismatch ? "np-mismatch" : undefined} />
          {mismatch && (
            <p id="np-mismatch" className="mt-1 text-xs au-err text-[#ff9a86]">
              No coinciden.
            </p>
          )}
        </div>
        <FormMessage error={state.error} />
        <button className="vz-auth-primary" disabled={pending || !passwordOk(password) || password !== confirm}>
          {pending ? "Guardando…" : "Guardar y entrar"}
        </button>
      </form>
    </div>
  );
}
