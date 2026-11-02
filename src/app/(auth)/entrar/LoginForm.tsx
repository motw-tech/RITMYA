"use client";
import Link from "next/link";
import { useActionState, useState } from "react";
import { sendMagicLink, signIn, type AuthState } from "../actions";
import { SocialButtons } from "../SocialButtons";
import type { AuthContent } from "@/lib/auth-providers";

/**
 * Pantalla de entrada: titular grande + botón "ENTRAR"; al pulsar aparece la tarjeta con redes, email y contraseña.
 * Con ?next= o ?error= se abre la tarjeta directamente.
 */
export function LoginForm({ next, auth, openCard = false, errorHint }: { next?: string; auth: AuthContent; openCard?: boolean; errorHint?: string }) {
  const [open, setOpen] = useState(openCard);
  const [email, setEmail] = useState("");
  const [step, setStep] = useState<"email" | "password" | "magic">("email");
  const [pwState, pwAction, pwPending] = useActionState(signIn, {} as AuthState);
  const [mlState, mlAction, mlPending] = useActionState(sendMagicLink, {} as AuthState);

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
        <p className="mt-6 text-sm text-white/70">
          ¿No tienes cuenta?{" "}
          <Link href="/registro" className="font-semibold text-brand hover:underline">
            Regístrate
          </Link>
        </p>
      </div>
    );
  }

  return (
    <div className="vz-auth-card w-full max-w-sm rounded-2xl border border-white/10 bg-[#141416]/95 p-6 shadow-[0_30px_80px_rgba(0,0,0,.6)] backdrop-blur sm:p-7">
      <div className="text-center">
        <h1 className="font-display text-2xl font-extrabold uppercase tracking-tight">{auth.login_title}</h1>
        <p className="mt-1 text-sm text-white/60">{auth.login_subtitle}</p>
      </div>
      {errorHint && <p className="mt-4 rounded-lg bg-[#ff5a36]/15 px-3 py-2 text-sm text-[#ff8a73]">{errorHint}</p>}

      <div className="mt-6">
        <SocialButtons auth={auth} next={next || "/app"} />
      </div>

      {step === "email" && (
        <form
          className="mt-5 space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (email.trim()) setStep("password");
          }}
        >
          <div>
            <label className="mb-1.5 block text-sm font-semibold" htmlFor="email">Correo electrónico</label>
            <input className="vz-auth-input" id="email" type="email" required autoComplete="email" placeholder="tu@correo.com" value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <button className="vz-auth-primary">Continuar</button>
        </form>
      )}

      {step === "password" && (
        <form action={pwAction} className="mt-5 space-y-4">
          {next && <input type="hidden" name="next" value={next} />}
          <input type="hidden" name="email" value={email} />
          <div className="flex items-center justify-between text-sm">
            <span className="truncate text-white/70">{email}</span>
            <button type="button" className="text-xs text-white/50 hover:text-white" onClick={() => setStep("email")}>Cambiar</button>
          </div>
          <div>
            <label className="mb-1.5 block text-sm font-semibold" htmlFor="password">Contraseña</label>
            <input className="vz-auth-input" id="password" name="password" type="password" required autoComplete="current-password" autoFocus />
          </div>
          {pwState.error && <p className="text-sm text-[#ff8a73]">{pwState.error}</p>}
          <button className="vz-auth-primary" disabled={pwPending}>
            {pwPending ? "Entrando…" : "Entrar"}
          </button>
          <button type="button" className="block w-full text-center text-xs text-white/50 hover:text-white" onClick={() => setStep("magic")}>
            Prefiero recibir un enlace por email
          </button>
        </form>
      )}

      {step === "magic" && (
        <form action={mlAction} className="mt-5 space-y-4">
          <input type="hidden" name="email" value={email} />
          <p className="text-sm text-white/70">
            Te enviamos un enlace a <strong className="text-white">{email}</strong>; al abrirlo entras sin contraseña.
          </p>
          {mlState.error && <p className="text-sm text-[#ff8a73]">{mlState.error}</p>}
          {mlState.info && <p className="text-sm text-[#9be37a]">{mlState.info}</p>}
          <button className="vz-auth-primary" disabled={mlPending}>
            {mlPending ? "Enviando…" : "Enviarme el enlace"}
          </button>
          <button type="button" className="block w-full text-center text-xs text-white/50 hover:text-white" onClick={() => setStep("password")}>
            Volver a la contraseña
          </button>
        </form>
      )}

      <p className="mt-6 text-center text-sm text-white/60">
        ¿No tienes cuenta?{" "}
        <Link href="/registro" className="font-semibold text-brand hover:underline">
          Regístrate
        </Link>
      </p>
    </div>
  );
}
