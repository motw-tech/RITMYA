"use client";
import Link from "next/link";
import { useActionState, useState } from "react";
import { sendMagicLink, signIn, type AuthState } from "../actions";
import { SocialButtons } from "../SocialButtons";
import type { OAuthProvider } from "@/lib/auth-providers";

export function LoginForm({ next, providers }: { next?: string; providers: OAuthProvider[] }) {
  const [mode, setMode] = useState<"password" | "magic">("password");
  const [pwState, pwAction, pwPending] = useActionState(signIn, {} as AuthState);
  const [mlState, mlAction, mlPending] = useActionState(sendMagicLink, {} as AuthState);

  return (
    <div className="card">
      <h1 className="text-2xl font-bold">Entrar</h1>
      <div className="mt-5">
        <SocialButtons providers={providers} intent="login" next={next || "/app"} />
      </div>
      <div className="mt-4 flex rounded-full border border-border p-1 text-sm">
        <button type="button" onClick={() => setMode("password")} className={`flex-1 rounded-full px-3 py-1.5 ${mode === "password" ? "bg-foreground text-white" : "text-muted"}`}>
          Con contraseña
        </button>
        <button type="button" onClick={() => setMode("magic")} className={`flex-1 rounded-full px-3 py-1.5 ${mode === "magic" ? "bg-foreground text-white" : "text-muted"}`}>
          Con enlace por email
        </button>
      </div>

      {mode === "password" ? (
        <form action={pwAction} className="mt-6 space-y-4">
          {next && <input type="hidden" name="next" value={next} />}
          <div>
            <label className="label" htmlFor="email">Email</label>
            <input className="input" id="email" name="email" type="email" required autoComplete="email" />
          </div>
          <div>
            <label className="label" htmlFor="password">Contraseña</label>
            <input className="input" id="password" name="password" type="password" required autoComplete="current-password" />
          </div>
          {pwState.error && <p className="text-sm text-danger">{pwState.error}</p>}
          <button className="btn-primary w-full" disabled={pwPending}>
            {pwPending ? "Entrando…" : "Entrar"}
          </button>
        </form>
      ) : (
        <form action={mlAction} className="mt-6 space-y-4">
          <div>
            <label className="label" htmlFor="email2">Email</label>
            <input className="input" id="email2" name="email" type="email" required autoComplete="email" />
            <p className="help">Te enviamos un enlace; al abrirlo entras sin contraseña.</p>
          </div>
          {mlState.error && <p className="text-sm text-danger">{mlState.error}</p>}
          {mlState.info && <p className="text-sm text-ok">{mlState.info}</p>}
          <button className="btn-primary w-full" disabled={mlPending}>
            {mlPending ? "Enviando…" : "Enviarme el enlace"}
          </button>
        </form>
      )}

      <p className="mt-6 text-center text-sm text-muted">
        ¿No tienes cuenta?{" "}
        <Link href="/registro" className="font-medium text-brand hover:underline">
          Crear cuenta
        </Link>
      </p>
    </div>
  );
}
