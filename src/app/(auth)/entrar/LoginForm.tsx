"use client";
import Link from "next/link";
import { startTransition, useActionState, useEffect, useRef, useState } from "react";
import { resendConfirmation, sendMagicLink, signIn, type AuthState } from "../actions";
import { SocialButtons } from "../SocialButtons";
import { FormMessage, PasswordField } from "../ui";
import type { AuthContent } from "@/lib/auth-providers";

/**
 * Pestaña «Entrar» (dentro de AccessForm): redes y, debajo, email y contraseña en un solo paso. «Prefiero recibir un
 * enlace por email» solo en la web: en la app de iOS el enlace se abriría en Safari, no en la app (`inApp`, decidido
 * en el servidor). `next` llega ya validado desde la página.
 */
export function LoginForm({ next, auth, inApp, email, setEmail }: { next: string; auth: AuthContent; inApp: boolean; email: string; setEmail: (v: string) => void }) {
  const [password, setPassword] = useState("");
  const [magic, setMagic] = useState(false);
  const [pwState, pwAction, pwPending] = useActionState(signIn, {} as AuthState);
  const [mlState, mlAction, mlPending] = useActionState(sendMagicLink, {} as AuthState);
  const [rsState, rsAction, rsPending] = useActionState(resendConfirmation, {} as AuthState);

  // Al pasar al enlace por email (o volver), el foco va al primer control nuevo (no se pierde al principio de la página).
  const passwordRef = useRef<HTMLInputElement>(null);
  const magicRef = useRef<HTMLInputElement>(null);
  const moved = useRef(false);
  useEffect(() => {
    if (!moved.current) return;
    (magic ? magicRef : passwordRef).current?.focus();
  }, [magic]);
  const toggleMagic = (v: boolean) => {
    moved.current = true;
    setMagic(v);
  };

  // Envío manual: con <form action> React vacía el formulario al terminar, también si hay error.
  const submitWith = (act: (d: FormData) => void) => (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    startTransition(() => act(data));
  };
  const resend = () => {
    const data = new FormData();
    data.set("email", email);
    startTransition(() => rsAction(data));
  };

  return (
    <>
      <div className="au-head text-center">
        <h1 className="au-title font-display text-2xl font-extrabold uppercase tracking-tight">{auth.login_title}</h1>
        <p className="au-muted mt-1 text-sm text-white/70">{auth.login_subtitle}</p>
      </div>

      <div className="mt-6">
        <SocialButtons auth={auth} next={next} legalNote dividerLabel={inApp ? "o" : "o con tu email"} />
      </div>

      {!magic || inApp ? (
        <form onSubmit={submitWith(pwAction)} className="mt-5 space-y-4">
          <input type="hidden" name="next" value={next} />
          <div>
            <label className="au-label mb-1.5 block text-sm font-semibold" htmlFor="login-email">{inApp ? "Correo electrónico" : "Email"}</label>
            <input className="vz-auth-input" id="login-email" name="email" type="email" required autoComplete="username" inputMode="email" placeholder="tu@correo.com" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={254} />
          </div>
          <PasswordField id="login-password" name="password" label="Contraseña" value={password} onChange={setPassword} autoComplete="current-password" inputRef={passwordRef} invalid={!!pwState.error} describedBy={pwState.error ? "login-error" : undefined} />
          <FormMessage id="login-error" error={pwState.error} />
          {pwState.code === "email_not_confirmed" && (
            <div className="au-muted text-sm text-white/75">
              ¿No te ha llegado?{" "}
              <button type="button" onClick={resend} className="au-link font-semibold text-brand hover:underline" disabled={rsPending}>
                {rsPending ? "Enviando…" : "Reenviar el email de confirmación"}
              </button>
              <div className="mt-2">
                <FormMessage error={rsState.error} info={rsState.info} />
              </div>
            </div>
          )}
          <button className="vz-auth-primary au-lg" disabled={pwPending}>
            {pwPending ? "Entrando…" : "Entrar"}
          </button>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <Link href="/recuperar" className="au-link text-white/70 hover:text-white hover:underline">
              ¿Has olvidado tu contraseña?
            </Link>
            {!inApp && (
              <button type="button" className="au-muted text-white/70 hover:text-white hover:underline" onClick={() => toggleMagic(true)}>
                Prefiero recibir un enlace por email
              </button>
            )}
          </div>
        </form>
      ) : (
        <form onSubmit={submitWith(mlAction)} className="mt-5 space-y-4">
          <input type="hidden" name="next" value={next} />
          <div>
            <label className="au-label mb-1.5 block text-sm font-semibold" htmlFor="magic-email">Email</label>
            <input ref={magicRef} className="vz-auth-input" id="magic-email" name="email" type="email" required autoComplete="email" inputMode="email" placeholder="tu@correo.com" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={254} aria-describedby="magic-hint" />
          </div>
          <p id="magic-hint" className="au-muted text-sm text-white/75">
            Te enviamos un enlace a tu correo; al abrirlo entras sin contraseña.
          </p>
          <FormMessage error={mlState.error} info={mlState.info} />
          <button className="vz-auth-primary au-lg" disabled={mlPending}>
            {mlPending ? "Enviando…" : "Enviarme el enlace"}
          </button>
          <button type="button" className="au-muted block w-full text-center text-xs text-white/70 hover:text-white hover:underline" onClick={() => toggleMagic(false)}>
            Volver a la contraseña
          </button>
        </form>
      )}
    </>
  );
}
