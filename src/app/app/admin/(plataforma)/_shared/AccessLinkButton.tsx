"use client";
import { useState, useTransition } from "react";
import { generateAccessLink } from "./access-actions";

/** Botón de la lista: genera un enlace de acceso de un solo uso para ese artista y lo muestra para copiar. */
export function AccessLinkButton({ email, name }: { email: string; name: string }) {
  const [link, setLink] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [pending, start] = useTransition();
  if (!email) return null;
  if (link) {
    return (
      <div className="flex flex-wrap items-center gap-1">
        <button type="button" className="btn-ghost px-2 text-xs" onClick={async () => { await navigator.clipboard.writeText(link); setCopied(true); }}>
          {copied ? "Copiado" : "Copiar enlace"}
        </button>
        <a className="btn-ghost px-2 text-xs" href={`https://wa.me/?text=${encodeURIComponent(`Hola ${name}, aquí tienes tu acceso a Viralizamos (de un solo uso, caduca en 1 hora): ${link}`)}`} target="_blank" rel="noreferrer">WhatsApp</a>
      </div>
    );
  }
  return (
    <div>
      <button
        type="button"
        className="btn-ghost px-2 text-xs"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await generateAccessLink(email);
            if (r.ok && r.link) setLink(r.link);
            else setErr(r.error ?? "Error");
          })
        }
      >
        {pending ? "Generando…" : "Enlace de acceso"}
      </button>
      {err && <p className="text-xs text-danger">{err}</p>}
    </div>
  );
}
