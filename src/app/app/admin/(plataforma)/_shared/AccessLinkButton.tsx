"use client";
import { useState, useTransition } from "react";
import { generateAccessLink } from "./access-actions";

/**
 * Botón de la lista: genera un enlace de un solo uso y lo muestra para copiar. `kind="password"`: enlace para crear (o
 * cambiar) la contraseña sin email, para quien no la tiene o no la recuerda.
 */
export function AccessLinkButton({ email, name, kind = "access" }: { email: string; name: string; kind?: "access" | "password" }) {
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
        <a className="btn-ghost px-2 text-xs" href={`https://wa.me/?text=${encodeURIComponent(kind === "password" ? `Hola ${name}, aquí tienes el enlace para crear tu contraseña de Ritmya (de un solo uso, caduca en 1 hora). Al abrirlo pulsa «Continuar» y escribe tu contraseña; después entra en ritmya.com/entrar con tu email y esa contraseña: ${link}` : `Hola ${name}, aquí tienes tu acceso a Ritmya (de un solo uso, caduca en 1 hora): ${link}`)}`} target="_blank" rel="noreferrer">WhatsApp</a>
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
            const r = await generateAccessLink(email, "/app", kind);
            if (r.ok && r.link) setLink(r.link);
            else setErr(r.error ?? "Error");
          })
        }
      >
        {pending ? "Generando…" : kind === "password" ? "Enlace para crear contraseña" : "Enlace de acceso"}
      </button>
      {err && <p className="text-xs text-danger">{err}</p>}
    </div>
  );
}
