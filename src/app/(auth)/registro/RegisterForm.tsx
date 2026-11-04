"use client";
import Link from "next/link";
import { startTransition, useActionState, useState } from "react";
import { signUp, type AuthState } from "../actions";
import { SocialButtons } from "../SocialButtons";
import { CARD } from "../card";
import { FormMessage, PasswordField, PasswordRulesList } from "../ui";
import { passwordOk } from "@/lib/password";
import type { AuthContent } from "@/lib/auth-providers";

/**
 * Registro de creadores. Campos controlados y envío sin reset: si el servidor devuelve un error,
 * nombre, email y casilla se conservan.
 */
export function RegisterForm({ auth, refCode }: { auth: AuthContent; refCode?: string }) {
  const [state, action, pending] = useActionState(signUp, {} as AuthState);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [consent, setConsent] = useState(false);
  const pwBad = password.length > 0 && !passwordOk(password);

  return (
    <div className={CARD}>
      <div className="text-center">
        <h1 className="font-display text-2xl font-extrabold uppercase tracking-tight">{auth.signup_title}</h1>
        <p className="mt-1 text-sm text-white/70">{auth.signup_subtitle}</p>
        {refCode && <p className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-brand/15 px-3 py-1 text-xs font-semibold text-brand">🎉 Vienes invitado por otro creador</p>}
      </div>

      <div className="mt-5">
        <SocialButtons auth={auth} next="/app" refCode={refCode} legalNote />
      </div>

      <form
        className="mt-5 space-y-4"
        onSubmit={(e) => {
          // Envío manual: con <form action> React vacía el formulario al terminar, también si hay error.
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          startTransition(() => action(data));
        }}
      >
        {refCode && <input type="hidden" name="ref" value={refCode} />}
        <div>
          <label className="mb-1.5 block text-sm font-semibold" htmlFor="full_name">Tu nombre</label>
          <input className="vz-auth-input" id="full_name" name="full_name" required autoComplete="name" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div>
          <label className="mb-1.5 block text-sm font-semibold" htmlFor="email">Correo electrónico</label>
          <input className="vz-auth-input" id="email" name="email" type="email" required autoComplete="email" inputMode="email" placeholder="tu@correo.com" maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <div>
          <PasswordField id="password" name="password" label="Contraseña" value={password} onChange={setPassword} autoComplete="new-password" invalid={pwBad} describedBy="password-rules" />
          <PasswordRulesList id="password-rules" value={password} />
        </div>
        <label className="flex items-start gap-2 text-xs text-white/75">
          <input type="checkbox" name="consent" required className="mt-0.5 accent-[var(--brand)]" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
          <span>
            Acepto los{" "}
            <Link href="/legal#terminos" className="underline hover:text-white" target="_blank">
              términos
            </Link>{" "}
            y la{" "}
            <Link href="/legal#privacidad" className="underline hover:text-white" target="_blank">
              política de privacidad
            </Link>
            .
          </span>
        </label>
        <FormMessage error={state.error} />
        <button className="vz-auth-primary" disabled={pending}>
          {pending ? "Creando cuenta…" : "Continuar"}
        </button>
      </form>

      <p className="mt-6 text-center text-sm text-white/70">
        ¿Ya tienes cuenta?{" "}
        <Link href="/entrar" className="font-semibold text-brand hover:underline">
          Entrar
        </Link>
      </p>
      <p className="mt-3 text-center text-xs text-white/65">
        ¿Eres artista, manager o sello?{" "}
        <Link href="/contacto" className="underline hover:text-white">
          Escríbenos
        </Link>{" "}
        y te damos acceso.
      </p>
    </div>
  );
}
