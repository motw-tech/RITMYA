"use client";
import Link from "next/link";
import { useActionState, useState } from "react";
import { signUp, type AuthState } from "../actions";
import { SocialButtons } from "../SocialButtons";
import type { OAuthProvider } from "@/lib/auth-providers";

export function RegisterForm({ initialRole, providers }: { initialRole?: "creator" | "artist"; providers: OAuthProvider[] }) {
  const [role, setRole] = useState<"creator" | "artist" | undefined>(initialRole);
  const [state, action, pending] = useActionState(signUp, {} as AuthState);

  if (!role) {
    return (
      <div className="card">
        <h1 className="text-2xl font-bold">¿Qué eres?</h1>
        <p className="mt-1 text-sm text-muted">Elige una opción para crear tu cuenta.</p>
        <div className="mt-6 grid gap-3">
          <button className="card text-left transition hover:border-brand" onClick={() => setRole("creator")}>
            <p className="font-semibold">Creador de contenido</p>
            <p className="text-sm text-muted">Quiero cobrar por vídeo con artistas y marcas.</p>
          </button>
          <button className="card text-left transition hover:border-brand" onClick={() => setRole("artist")}>
            <p className="font-semibold">Artista, manager o sello</p>
            <p className="text-sm text-muted">Quiero lanzar campañas con creadores.</p>
          </button>
        </div>
        <p className="mt-6 text-sm text-muted">
          ¿Ya tienes cuenta?{" "}
          <Link href="/entrar" className="font-medium text-brand hover:underline">
            Entrar
          </Link>
        </p>
      </div>
    );
  }

  return (
    <form action={action} className="card space-y-4">
      <input type="hidden" name="role" value={role} />
      <div>
        <p className="eyebrow">{role === "creator" ? "Creador" : "Artista o sello"}</p>
        <h1 className="mt-1 text-2xl font-bold">Crea tu cuenta</h1>
        <button type="button" onClick={() => setRole(undefined)} className="mt-1 text-xs text-muted hover:underline">
          Cambiar tipo de cuenta
        </button>
      </div>
      <SocialButtons providers={providers} role={role} intent="signup" next="/app" />
      <div>
        <label className="label" htmlFor="full_name">{role === "creator" ? "Tu nombre" : "Nombre artístico o del sello"}</label>
        <input className="input" id="full_name" name="full_name" required autoComplete="name" />
      </div>
      <div>
        <label className="label" htmlFor="email">Email</label>
        <input className="input" id="email" name="email" type="email" required autoComplete="email" />
      </div>
      <div>
        <label className="label" htmlFor="password">Contraseña</label>
        <input className="input" id="password" name="password" type="password" required minLength={8} autoComplete="new-password" />
        <p className="help">Mínimo 8 caracteres.</p>
      </div>
      <label className="flex items-start gap-2 text-xs text-muted">
        <input type="checkbox" name="consent" required className="mt-0.5" />
        <span>
          Acepto los{" "}
          <Link href="/legal#terminos" className="underline" target="_blank">
            términos
          </Link>{" "}
          y la{" "}
          <Link href="/legal#privacidad" className="underline" target="_blank">
            política de privacidad
          </Link>
          .
        </span>
      </label>
      {state.error && <p className="text-sm text-danger">{state.error}</p>}
      <button className="btn-primary w-full" disabled={pending}>
        {pending ? "Creando cuenta…" : "Crear cuenta"}
      </button>
      <p className="text-center text-sm text-muted">
        ¿Ya tienes cuenta?{" "}
        <Link href="/entrar" className="font-medium text-brand hover:underline">
          Entrar
        </Link>
      </p>
    </form>
  );
}
