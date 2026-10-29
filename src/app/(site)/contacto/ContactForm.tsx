"use client";
import { useActionState } from "react";
import { sendContact, type ContactState } from "./actions";

const initial: ContactState = { ok: false };

export function ContactForm() {
  const [state, action, pending] = useActionState(sendContact, initial);
  if (state.ok) {
    return (
      <div className="card">
        <h2 className="text-lg font-semibold">Mensaje enviado</h2>
        <p className="mt-2 text-sm text-muted">Gracias. Te contestamos en 24 horas laborables.</p>
      </div>
    );
  }
  return (
    <form action={action} className="card space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor="name">Nombre</label>
          <input className="input" id="name" name="name" required maxLength={120} />
        </div>
        <div>
          <label className="label" htmlFor="email">Email</label>
          <input className="input" id="email" name="email" type="email" required maxLength={200} />
        </div>
      </div>
      <div>
        <label className="label" htmlFor="kind">Soy</label>
        <select className="input" id="kind" name="kind" defaultValue="artista">
          <option value="creador">Creador de contenido</option>
          <option value="artista">Artista o manager</option>
          <option value="sello">Sello discográfico</option>
          <option value="marca">Marca</option>
          <option value="otro">Otro</option>
        </select>
      </div>
      <div>
        <label className="label" htmlFor="message">Mensaje</label>
        <textarea className="input min-h-32" id="message" name="message" required maxLength={3000} />
      </div>
      {/* Honeypot anti-spam */}
      <input type="text" name="website" tabIndex={-1} autoComplete="off" className="hidden" aria-hidden />
      <label className="flex items-start gap-2 text-xs text-muted">
        <input type="checkbox" name="consent" required className="mt-0.5" />
        <span>Acepto que Viralizamos trate mis datos para responder a esta consulta. <a className="underline" href="/legal#privacidad">Política de privacidad</a>.</span>
      </label>
      {state.error && <p className="text-sm text-danger">{state.error}</p>}
      <button className="btn-primary" disabled={pending}>
        {pending ? "Enviando…" : "Enviar"}
      </button>
    </form>
  );
}
