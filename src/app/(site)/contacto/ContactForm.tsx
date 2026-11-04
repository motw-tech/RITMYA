"use client";
import Link from "next/link";
import { useActionState, useRef, useState } from "react";
import { contactToken, sendContact, type ContactFields, type ContactState } from "./actions";
import { CONTACT_LIMITS } from "./limits";

const initial: ContactState = { ok: false };

/**
 * Formulario de contacto. Campos controlados: tras un error del servidor no se pierde lo escrito.
 * Antispam sin cambiar el diseño: honeypot fuera de pantalla, token firmado con la hora de inicio (tiempo mínimo
 * de rellenado) y límite de envíos por IP y email en el servidor.
 */
export function ContactForm({ responsible, email }: { responsible: string; email: string }) {
  const [state, action, pending] = useActionState(sendContact, initial);
  const [f, setF] = useState<ContactFields>({ name: "", email: "", kind: "artista", message: "" });
  const [consent, setConsent] = useState(false);
  const [token, setToken] = useState("");
  const asked = useRef(false);

  // El token se pide al empezar a rellenar (no al cargar: la página es estática y se sirve desde caché).
  const start = () => {
    if (asked.current) return;
    asked.current = true;
    contactToken().then(setToken).catch(() => (asked.current = false));
  };

  if (state.ok) {
    return (
      <div className="card" role="status">
        <h2 className="text-lg font-semibold">Mensaje enviado</h2>
        <p className="mt-2 text-sm text-muted">Gracias. Te contestamos en 24 horas laborables.</p>
      </div>
    );
  }
  const err = state.fieldErrors ?? {};
  const set = (k: keyof ContactFields) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setF((x) => ({ ...x, [k]: e.target.value }));
  const fieldProps = (k: keyof ContactFields) => ({
    id: k,
    name: k,
    value: f[k],
    onChange: set(k),
    "aria-invalid": err[k] ? true : undefined,
    "aria-describedby": err[k] ? `${k}-error` : undefined,
  });
  const fieldError = (k: keyof ContactFields | "consent") =>
    err[k] ? (
      <p id={`${k}-error`} className="mt-1 text-xs text-danger">
        {err[k]}
      </p>
    ) : null;

  return (
    <form action={action} onFocus={start} className="card space-y-4" noValidate={false}>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor="name">Nombre</label>
          <input className="input" autoComplete="name" required minLength={CONTACT_LIMITS.name[0]} maxLength={CONTACT_LIMITS.name[1]} {...fieldProps("name")} />
          {fieldError("name")}
        </div>
        <div>
          <label className="label" htmlFor="email">Email</label>
          <input className="input" type="email" autoComplete="email" required maxLength={CONTACT_LIMITS.email[1]} {...fieldProps("email")} />
          {fieldError("email")}
        </div>
      </div>
      <div>
        <label className="label" htmlFor="kind">Soy</label>
        <select className="input" {...fieldProps("kind")}>
          <option value="creador">Creador de contenido</option>
          <option value="artista">Artista o manager</option>
          <option value="sello">Sello discográfico</option>
          <option value="marca">Marca</option>
          <option value="otro">Otro</option>
        </select>
      </div>
      <div>
        <label className="label" htmlFor="message">Mensaje</label>
        <textarea className="input min-h-32" required minLength={CONTACT_LIMITS.message[0]} maxLength={CONTACT_LIMITS.message[1]} {...fieldProps("message")} />
        {fieldError("message")}
      </div>
      {/* Antispam: campo trampa fuera de pantalla (no display:none, que los bots detectan) y token de inicio. */}
      <div aria-hidden className="absolute -left-[9999px] h-px w-px overflow-hidden">
        <label htmlFor="website">No rellenes este campo</label>
        <input type="text" id="website" name="website" tabIndex={-1} autoComplete="off" defaultValue="" />
      </div>
      <input type="hidden" name="token" value={token} />
      <div>
        <label className="flex items-start gap-2 text-xs text-muted">
          <input
            type="checkbox"
            name="consent"
            required
            className="mt-0.5"
            checked={consent}
            onChange={(e) => setConsent(e.target.checked)}
            aria-invalid={err.consent ? true : undefined}
            aria-describedby={`contacto-rgpd${err.consent ? " consent-error" : ""}`}
          />
          <span>
            He leído la información sobre protección de datos y acepto que se traten mis datos para responder a esta consulta.{" "}
            <Link className="underline" href="/legal#privacidad">
              Política de privacidad
            </Link>
            .
          </span>
        </label>
        {fieldError("consent")}
        {/* Primera capa de información (art. 13 RGPD y 11 LOPDGDD). */}
        <p id="contacto-rgpd" className="mt-2 text-xs text-muted">
          <strong className="font-semibold">Responsable:</strong> {responsible}. <strong className="font-semibold">Finalidad:</strong> responder a tu consulta.{" "}
          <strong className="font-semibold">Legitimación:</strong> tu consentimiento. <strong className="font-semibold">Destinatarios:</strong> no se ceden datos; los tratan nuestros proveedores de alojamiento y email.{" "}
          <strong className="font-semibold">Conservación:</strong> 12 meses. <strong className="font-semibold">Derechos:</strong> acceso, rectificación, supresión y otros{email ? ` escribiendo a ${email}` : ""}.
        </p>
      </div>
      {state.error && (
        <div role="alert" className="text-sm text-danger">
          {state.error}
        </div>
      )}
      <button className="btn-primary" disabled={pending}>
        {pending ? "Enviando…" : "Enviar"}
      </button>
    </form>
  );
}
