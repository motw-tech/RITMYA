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
 * Registro de creadores y de artistas o sellos (reunión del 07/11/2026: los artistas también se dan de alta solos y su
 * cuenta queda en revisión hasta que Ritmya la acepta). Los artistas se registran con email: el alta con Google crea
 * siempre una cuenta de creador. Campos controlados y envío sin reset: si el servidor devuelve un error,
 * nombre, email y casilla se conservan.
 */
/** invitedBy: nombre del enlace del equipo (sin comisión): deja elegir creador o artista. Sin él, refCode es de un creador. */
export function RegisterForm({ auth, refCode, invitedBy, artistOnly = false, initialKind = "creator" }: { auth: AuthContent; refCode?: string; invitedBy?: string; artistOnly?: boolean; initialKind?: "creator" | "artist" }) {
  const creatorRef = !!refCode && !invitedBy;
  // artistOnly: enlace de otra cuenta de artista (referidos de artistas), solo para dar de alta artistas o sellos.
  const [state, action, pending] = useActionState(signUp, {} as AuthState);
  const [kind, setKind] = useState<"creator" | "artist">(creatorRef ? "creator" : artistOnly ? "artist" : (state.values?.kind as "creator" | "artist" | undefined) ?? initialKind);
  const [orgName, setOrgName] = useState("");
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
        {refCode && <p className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-brand/15 px-3 py-1 text-xs font-semibold text-brand">🎉 {invitedBy ? `Te invita ${invitedBy}` : "Vienes invitado por otro creador"}</p>}
      </div>

      {!creatorRef && !artistOnly && (
        <div className="mt-5 grid grid-cols-2 gap-1 rounded-xl border border-white/10 bg-black/30 p-1 text-sm" role="radiogroup" aria-label="Tipo de cuenta">
          {([["creator", "Soy creador"], ["artist", "Soy artista o sello"]] as const).map(([v, l]) => (
            <button key={v} type="button" role="radio" aria-checked={kind === v} onClick={() => setKind(v)} className={`rounded-lg px-3 py-2 font-semibold transition ${kind === v ? "bg-brand text-white" : "text-white/70 hover:text-white"}`}>{l}</button>
          ))}
        </div>
      )}

      {kind === "creator" && (
        <div className="mt-5">
          <SocialButtons auth={auth} next="/app" refCode={refCode} legalNote />
        </div>
      )}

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
        <input type="hidden" name="kind" value={kind} />
        {kind === "artist" && (
          <div>
            <label className="mb-1.5 block text-sm font-semibold" htmlFor="org_name">Nombre del artista o del sello</label>
            <input className="vz-auth-input" id="org_name" name="org_name" required maxLength={120} value={orgName} onChange={(e) => setOrgName(e.target.value)} />
          </div>
        )}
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
            </Link>{" "}
            y confirmo que tengo 18 años o más.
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
      {kind === "artist" && <p className="mt-3 text-center text-xs text-white/65">Revisamos cada cuenta de artista antes de que pueda lanzar campañas. Mientras tanto puedes entrar y verlo todo.</p>}
    </div>
  );
}
