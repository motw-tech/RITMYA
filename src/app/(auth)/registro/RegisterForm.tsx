"use client";
import { startTransition, useActionState, useState } from "react";
import { signUp, type AuthState } from "../actions";
import { SocialButtons } from "../SocialButtons";
import { FormMessage, PasswordField, PasswordRulesList } from "../ui";
import { passwordOk } from "@/lib/password";
import type { AuthContent } from "@/lib/auth-providers";
import { LegalLink } from "@/components/LegalLink";

/**
 * Registro de creadores y de artistas o sellos (reunión del 07/11/2026: los artistas también se dan de alta solos y su
 * cuenta queda en revisión hasta que Ritmya la acepta). Los artistas se registran con email: el alta con Google crea
 * siempre una cuenta de creador. Campos controlados y envío sin reset: si el servidor devuelve un error,
 * nombre, email y casilla se conservan.
 */
/** invitedBy: nombre del enlace del equipo (sin comisión): deja elegir creador o artista. Sin él, refCode es de un creador. */
export interface SignupOptions {
  refCode?: string;
  invitedBy?: string;
  artistOnly?: boolean;
  initialKind?: "creator" | "artist";
}

/**
 * Pestaña «Crear cuenta» (dentro de AccessForm). El email lo comparte con la pestaña «Entrar».
 * Sin enlace de invitación se puede escribir el código en «¿Te ha invitado alguien?» (web y app): viaja como `ref`
 * igual que el del enlace y signUp lo vincula si es válido (applyReferral / applyArtistInviteLink).
 */
export function RegisterForm({ auth, refCode, invitedBy, artistOnly = false, initialKind = "creator", email, setEmail, inApp = false }: SignupOptions & { auth: AuthContent; email: string; setEmail: (v: string) => void; inApp?: boolean }) {
  const [typedRef, setTypedRef] = useState("");
  const creatorRef = !!refCode && !invitedBy;
  // artistOnly: enlace de otra cuenta de artista (referidos de artistas), solo para dar de alta artistas o sellos.
  const [state, action, pending] = useActionState(signUp, {} as AuthState);
  const [kind, setKind] = useState<"creator" | "artist">(creatorRef ? "creator" : artistOnly ? "artist" : (state.values?.kind as "creator" | "artist" | undefined) ?? initialKind);
  const [orgName, setOrgName] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [consent, setConsent] = useState(false);
  const pwBad = password.length > 0 && !passwordOk(password);
  const canSwitch = !creatorRef && !artistOnly;
  // «¿Te ha invitado alguien?»: en la app, arriba del formulario (como hasta ahora); en la web, encima de Apple y Google
  // (auditoría 01/12/2026: debajo se perdía al registrarse con ellos). Fuera del <form>, va unida a él con `form`.
  const inviteBox = !refCode && (
    <div className="au-invite rounded-[14px] border border-brand/40 bg-brand/10 p-4">
      <label className="au-label block text-sm font-bold" htmlFor="signup-ref">¿Te ha invitado alguien o tienes un código?</label>
      <input className="vz-auth-input mt-2" id="signup-ref" name="ref" form="signup-form" placeholder="Código (opcional)" autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={20} value={typedRef} onChange={(e) => setTypedRef(e.target.value.trim().toLowerCase())} />
    </div>
  );

  return (
    <>
      <div className="au-head text-center">
        <h1 className="au-title font-display text-2xl font-extrabold uppercase tracking-tight">{auth.signup_title}</h1>
        <p className="au-muted mt-1 text-sm text-white/70">{auth.signup_subtitle}</p>
        {refCode && <p className="au-badge mt-2 inline-flex items-center gap-1.5 rounded-full bg-brand/15 px-3 py-1 text-xs font-semibold text-brand">🎉 {invitedBy ? `Te invita ${invitedBy}` : "Vienes invitado por otro creador"}</p>}
      </div>

      {canSwitch && (
        <div className="au-seg mt-5 grid grid-cols-2 gap-1 rounded-xl border border-white/10 bg-black/30 p-1 text-sm" role="radiogroup" aria-label="Tipo de cuenta">
          {([["creator", "Soy creador"], ["artist", "Soy artista o sello"]] as const).map(([v, l]) => (
            <button key={v} type="button" role="radio" aria-checked={kind === v} onClick={() => setKind(v)} className={`au-seg-tab rounded-lg px-3 py-2 font-semibold transition ${kind === v ? "bg-brand text-on-brand" : "text-white/70 hover:text-white"}`}>{l}</button>
          ))}
        </div>
      )}

      {!inApp && inviteBox && <div className="mt-5">{inviteBox}</div>}

      {kind === "creator" && (
        <div className="mt-5">
          <SocialButtons auth={auth} next="/app" refCode={refCode ?? (typedRef || undefined)} legalNote dividerLabel={inApp ? "o" : "o con tu email"} />
        </div>
      )}

      <form
        id="signup-form"
        className="mt-5 space-y-4"
        onSubmit={(e) => {
          // Envío manual: con <form action> React vacía el formulario al terminar, también si hay error.
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          startTransition(() => action(data));
        }}
      >
        {refCode && <input type="hidden" name="ref" value={refCode} />}
        {/* Sin enlace de invitación se puede escribir el código: si es válido, se vincula al alta (signUp → applyReferral). */}
        {inApp && inviteBox}
        <input type="hidden" name="kind" value={kind} />
        {kind === "artist" && (
          <div>
            <label className="au-label mb-1.5 block text-sm font-semibold" htmlFor="org_name">Nombre del artista o del sello</label>
            <input className="vz-auth-input" id="org_name" name="org_name" required maxLength={120} value={orgName} onChange={(e) => setOrgName(e.target.value)} />
          </div>
        )}
        <div>
          <label className="au-label mb-1.5 block text-sm font-semibold" htmlFor="full_name">Tu nombre</label>
          <input className="vz-auth-input" id="full_name" name="full_name" required autoComplete="name" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div>
          <label className="au-label mb-1.5 block text-sm font-semibold" htmlFor="signup-email">{inApp ? "Correo electrónico" : "Email"}</label>
          <input className="vz-auth-input" id="signup-email" name="email" type="email" required autoComplete="email" inputMode="email" placeholder="tu@correo.com" maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <div>
          <PasswordField id="signup-password" name="password" label="Contraseña" value={password} onChange={setPassword} autoComplete="new-password" invalid={pwBad} describedBy="password-rules" placeholder={inApp ? undefined : "Mínimo 8 caracteres"} />
          <PasswordRulesList id="password-rules" value={password} />
        </div>
        <label className="au-muted flex items-start gap-2 text-xs text-white/75">
          <input type="checkbox" name="consent" required className="mt-0.5 shrink-0 accent-[var(--brand)]" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
          <span>
            Tengo 18 años o más y acepto los{" "}
            {/* TXT-1: el artista acepta los términos de artistas, no los de creador. */}
            <LegalLink section={kind === "artist" ? "terminos-artistas" : "terminos"} className="au-muted underline hover:text-white">
              términos
            </LegalLink>{" "}
            y la{" "}
            <LegalLink section="privacidad" className="au-muted underline hover:text-white">
              política de privacidad
            </LegalLink>
            .
          </span>
        </label>
        <FormMessage error={state.error} />
        <button className="vz-auth-primary au-lg" disabled={pending}>
          {pending ? "Creando cuenta…" : inApp ? "Continuar" : "Crear cuenta"}
        </button>
      </form>

      {kind === "artist" && <p className="au-muted mt-4 text-center text-xs text-white/65">Revisamos cada cuenta de artista antes de que pueda lanzar campañas. Mientras tanto puedes entrar y verlo todo.</p>}
      {/* El mismo cambio que el conmutador de arriba, como en el diseño web («¿Eres artista o sello? Entra aquí»). */}
      {canSwitch && !inApp && (
        <p className="mt-4 text-center text-[13px]">
          <button type="button" className="au-link font-semibold text-brand hover:underline" onClick={() => setKind(kind === "creator" ? "artist" : "creator")}>
            {kind === "creator" ? "¿Eres artista o sello? Entra aquí" : "¿Eres influencer? Entra aquí"}
          </button>
        </p>
      )}
    </>
  );
}
