"use client";
import { useState, useTransition } from "react";
import { requestEmailChange } from "@/lib/password-actions";
import { PROVIDER_LABEL, type OAuthProvider } from "@/lib/auth-providers";

/**
 * Cambio de email con reautenticación (contraseña actual, o haber entrado hace poco si la cuenta no tiene)
 * y aviso de la doble confirmación (email actual y email nuevo). `status` llega de la vuelta del enlace.
 */
export function EmailChange({ email, provider, hasPassword, status }: { email: string; provider: string; hasPassword: boolean; status?: "confirmado" | "pendiente" }) {
  const [newEmail, setNewEmail] = useState(email);
  const [password, setPassword] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(
    status === "confirmado" ? { ok: true, text: `Email cambiado. Ahora entras con ${email}.` } : status === "pendiente" ? { ok: true, text: "Confirmado en uno de los dos correos. Abre también el enlace del otro para completar el cambio." } : null,
  );
  const [pending, start] = useTransition();
  const social = provider !== "email";
  return (
    <form
      className="space-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await requestEmailChange({ email: newEmail, password: hasPassword ? password : undefined });
          setMsg(r.ok ? { ok: true, text: r.info ?? "Revisa tu correo." } : { ok: false, text: r.error ?? "Error" });
          if (r.ok) setPassword("");
        });
      }}
    >
      <label className="label" htmlFor="email-new">Email</label>
      <input id="email-new" type="email" className="input" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} autoComplete="email" maxLength={254} required />
      {newEmail.trim().toLowerCase() !== email.toLowerCase() && hasPassword && (
        <>
          <label className="label" htmlFor="email-password">Tu contraseña actual</label>
          <input id="email-password" type="password" className="input" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" maxLength={200} required />
        </>
      )}
      <p className="help">
        {social ? `Entras con ${PROVIDER_LABEL[provider as OAuthProvider] ?? provider}. ` : ""}Te enviaremos un enlace a tu email actual y otro al nuevo: tendrás que confirmarlo en los dos.
        {!hasPassword && " Por seguridad, tienes que haber entrado hace menos de 15 minutos."}
      </p>
      <button className="btn-secondary text-xs" disabled={pending || newEmail.trim().toLowerCase() === email.toLowerCase() || (hasPassword && !password)}>
        {pending ? "Enviando…" : "Cambiar email"}
      </button>
      {msg && (
        <p role={msg.ok ? "status" : "alert"} className={`text-sm ${msg.ok ? "text-ok" : "text-danger"}`}>
          {msg.text}
        </p>
      )}
    </form>
  );
}
