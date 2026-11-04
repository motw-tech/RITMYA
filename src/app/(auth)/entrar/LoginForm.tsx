"use client";
import Link from "next/link";
import { useActionState, useEffect, useRef, useState } from "react";
import { resendConfirmation, sendMagicLink, signIn, type AuthState } from "../actions";
import { SocialButtons } from "../SocialButtons";
import { CARD } from "../card";
import { FormMessage, PasswordField } from "../ui";
import type { AuthContent } from "@/lib/auth-providers";

type Step = "email" | "password" | "magic";

/**
 * Pantalla de entrada: titular grande + botón "ENTRAR"; al pulsar aparece la tarjeta con redes, email y contraseña.
 * Con ?next= o ?error= se abre la tarjeta directamente. `next` llega ya validado desde la página.
 */
export function LoginForm({ next, auth, openCard = false, errorHint }: { next: string; auth: AuthContent; openCard?: boolean; errorHint?: string }) {
  const [open, setOpen] = useState(openCard);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [step, setStep] = useState<Step>("email");
  const [pwState, pwAction, pwPending] = useActionState(signIn, {} as AuthState);
  const [mlState, mlAction, mlPending] = useActionState(sendMagicLink, {} as AuthState);
  const [rsState, rsAction, rsPending] = useActionState(resendConfirmation, {} as AuthState);

  // Al cambiar de paso, el foco va al primer control del paso nuevo (no se pierde al principio de la página).
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const magicRef = useRef<HTMLButtonElement>(null);
  const moved = useRef(false);
  useEffect(() => {
    if (!moved.current) return;
    (step === "email" ? emailRef : step === "password" ? passwordRef : magicRef).current?.focus();
  }, [step]);
  const goTo = (s: Step) => {
    moved.current = true;
    setStep(s);
  };

  if (!open) {
    return (
      <div className="vz-auth-card w-full max-w-xl text-center">
        <h1 className="font-display text-5xl font-extrabold uppercase leading-[0.95] tracking-tight sm:text-7xl">
          {auth.headline}
          <br />
          <span className="text-brand">{auth.highlight}</span>
        </h1>
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="mt-9 inline-flex items-center gap-2 rounded-2xl border-4 border-black/60 bg-brand px-10 py-4 text-lg font-extrabold uppercase tracking-wide text-white shadow-[0_0_0_2px_rgba(255,255,255,.08),0_18px_40px_rgba(0,0,0,.5)] transition hover:brightness-110 active:scale-[.98]"
        >
          {auth.cta_label}
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M5 12h14M13 6l6 6-6 6" /></svg>
        </button>
        <p className="mt-6 text-sm text-white/75">
          ¿No tienes cuenta?{" "}
          <Link href="/registro" className="font-semibold text-brand hover:underline">
            Regístrate
          </Link>
        </p>
      </div>
    );
  }

  return (
    <div className={CARD}>
      <div className="text-center">
        <h1 className="font-display text-2xl font-extrabold uppercase tracking-tight">{auth.login_title}</h1>
        <p className="mt-1 text-sm text-white/70">{auth.login_subtitle}</p>
      </div>
      {errorHint && (
        <div className="mt-4">
          <FormMessage error={errorHint} />
        </div>
      )}

      <div className="mt-6">
        <SocialButtons auth={auth} next={next} legalNote />
      </div>

      {step === "email" && (
        <form
          className="mt-5 space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (email.trim()) goTo("password");
          }}
        >
          <div>
            <label className="mb-1.5 block text-sm font-semibold" htmlFor="email">Correo electrónico</label>
            <input ref={emailRef} className="vz-auth-input" id="email" name="email" type="email" required autoComplete="username" inputMode="email" placeholder="tu@correo.com" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={254} />
          </div>
          <button className="vz-auth-primary">Continuar</button>
        </form>
      )}

      {step === "password" && (
        <form action={pwAction} className="mt-5 space-y-4">
          <input type="hidden" name="next" value={next} />
          {/* El email va en un campo real (oculto a la vista) para que los gestores de contraseñas lo asocien. */}
          <label className="sr-only" htmlFor="login-username">Correo electrónico</label>
          <input id="login-username" className="sr-only" type="email" name="email" autoComplete="username" value={email} readOnly tabIndex={-1} />
          <div className="flex items-center justify-between text-sm">
            <span className="truncate text-white/75">{email}</span>
            <button type="button" className="text-xs text-white/70 underline-offset-2 hover:text-white hover:underline" onClick={() => goTo("email")}>
              Cambiar<span className="sr-only"> de email</span>
            </button>
          </div>
          <PasswordField id="password" name="password" label="Contraseña" value={password} onChange={setPassword} autoComplete="current-password" inputRef={passwordRef} invalid={!!pwState.error} describedBy={pwState.error ? "login-error" : undefined} />
          <FormMessage id="login-error" error={pwState.error} />
          {pwState.code === "email_not_confirmed" && (
            <div className="text-sm text-white/75">
              ¿No te ha llegado?{" "}
              <button type="submit" formAction={rsAction} formNoValidate className="font-semibold text-brand hover:underline" disabled={rsPending}>
                {rsPending ? "Enviando…" : "Reenviar el email de confirmación"}
              </button>
              <div className="mt-2">
                <FormMessage error={rsState.error} info={rsState.info} />
              </div>
            </div>
          )}
          <button className="vz-auth-primary" disabled={pwPending}>
            {pwPending ? "Entrando…" : "Entrar"}
          </button>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <Link href="/recuperar" className="text-white/70 hover:text-white hover:underline">
              ¿Has olvidado tu contraseña?
            </Link>
            <button type="button" className="text-white/70 hover:text-white hover:underline" onClick={() => goTo("magic")}>
              Prefiero recibir un enlace por email
            </button>
          </div>
        </form>
      )}

      {step === "magic" && (
        <form action={mlAction} className="mt-5 space-y-4">
          <input type="hidden" name="email" value={email} />
          <input type="hidden" name="next" value={next} />
          <p className="text-sm text-white/75">
            Te enviamos un enlace a <strong className="text-white">{email}</strong>; al abrirlo entras sin contraseña.
          </p>
          <FormMessage error={mlState.error} info={mlState.info} />
          <button ref={magicRef} className="vz-auth-primary" disabled={mlPending}>
            {mlPending ? "Enviando…" : "Enviarme el enlace"}
          </button>
          <button type="button" className="block w-full text-center text-xs text-white/70 hover:text-white hover:underline" onClick={() => goTo("password")}>
            Volver a la contraseña
          </button>
        </form>
      )}

      <p className="mt-6 text-center text-sm text-white/70">
        ¿No tienes cuenta?{" "}
        <Link href="/registro" className="font-semibold text-brand hover:underline">
          Regístrate
        </Link>
      </p>
    </div>
  );
}
