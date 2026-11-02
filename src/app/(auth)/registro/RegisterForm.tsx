"use client";
import Link from "next/link";
import { useActionState, useState } from "react";
import { signUp, type AuthState } from "../actions";
import { SocialButtons } from "../SocialButtons";
import type { AuthContent } from "@/lib/auth-providers";

export function RegisterForm({ initialRole, auth }: { initialRole?: "creator" | "artist"; auth: AuthContent }) {
  const [role, setRole] = useState<"creator" | "artist">(initialRole ?? "creator");
  const [state, action, pending] = useActionState(signUp, {} as AuthState);

  return (
    <div className="vz-auth-card w-full max-w-sm rounded-2xl border border-white/10 bg-[#141416]/95 p-6 shadow-[0_30px_80px_rgba(0,0,0,.6)] backdrop-blur sm:p-7">
      <div className="text-center">
        <h1 className="font-display text-2xl font-extrabold uppercase tracking-tight">{auth.signup_title}</h1>
        <p className="mt-1 text-sm text-white/60">{auth.signup_subtitle}</p>
      </div>

      {/* Tipo de cuenta */}
      <div className="mt-5 grid grid-cols-2 gap-1 rounded-xl border border-white/10 bg-white/5 p-1 text-sm font-semibold">
        <button type="button" onClick={() => setRole("creator")} className={`rounded-lg px-3 py-2 transition ${role === "creator" ? "bg-brand text-white" : "text-white/60 hover:text-white"}`}>
          Soy creador
        </button>
        <button type="button" onClick={() => setRole("artist")} className={`rounded-lg px-3 py-2 transition ${role === "artist" ? "bg-brand text-white" : "text-white/60 hover:text-white"}`}>
          Soy artista o sello
        </button>
      </div>

      <div className="mt-5">
        <SocialButtons auth={auth} role={role} next="/app" />
      </div>

      <form action={action} className="mt-5 space-y-4">
        <input type="hidden" name="role" value={role} />
        <div>
          <label className="mb-1.5 block text-sm font-semibold" htmlFor="full_name">{role === "creator" ? "Tu nombre" : "Nombre artístico o del sello"}</label>
          <input className="vz-auth-input" id="full_name" name="full_name" required autoComplete="name" />
        </div>
        <div>
          <label className="mb-1.5 block text-sm font-semibold" htmlFor="email">Correo electrónico</label>
          <input className="vz-auth-input" id="email" name="email" type="email" required autoComplete="email" placeholder="tu@correo.com" />
        </div>
        <div>
          <label className="mb-1.5 block text-sm font-semibold" htmlFor="password">Contraseña</label>
          <input className="vz-auth-input" id="password" name="password" type="password" required minLength={8} autoComplete="new-password" />
          <p className="mt-1 text-xs text-white/40">Mínimo 8 caracteres.</p>
        </div>
        <label className="flex items-start gap-2 text-xs text-white/60">
          <input type="checkbox" name="consent" required className="mt-0.5 accent-[var(--brand)]" />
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
        {state.error && <p className="text-sm text-[#ff8a73]">{state.error}</p>}
        <button className="vz-auth-primary" disabled={pending}>
          {pending ? "Creando cuenta…" : "Continuar"}
        </button>
      </form>

      <p className="mt-6 text-center text-sm text-white/60">
        ¿Ya tienes cuenta?{" "}
        <Link href="/entrar" className="font-semibold text-brand hover:underline">
          Entrar
        </Link>
      </p>
    </div>
  );
}
