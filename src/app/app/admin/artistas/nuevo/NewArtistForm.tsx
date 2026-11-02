"use client";
import Link from "next/link";
import { useActionState, useState } from "react";
import { createArtist, type NewArtistState } from "./actions";

export function NewArtistForm() {
  const [state, action, pending] = useActionState(createArtist, {} as NewArtistState);
  const [copied, setCopied] = useState(false);
  if (state.link) {
    return (
      <div className="card max-w-2xl space-y-4">
        <p className="eyebrow">Cuenta creada</p>
        <h2 className="text-xl font-bold">{state.name} ya tiene acceso</h2>
        <p className="text-sm text-muted">Envíale este enlace por WhatsApp o email. Al abrirlo entra directamente a su panel, sin contraseña. Es de un solo uso; si caduca, genera otro desde la lista de artistas.</p>
        <textarea readOnly className="input h-24 font-mono text-xs" value={state.link} onFocus={(e) => e.currentTarget.select()} />
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="btn-primary"
            onClick={async () => {
              await navigator.clipboard.writeText(state.link!);
              setCopied(true);
            }}
          >
            {copied ? "Copiado" : "Copiar enlace"}
          </button>
          <a className="btn-secondary" href={`https://wa.me/?text=${encodeURIComponent(`Hola ${state.name}, aquí tienes tu acceso a Viralizamos: ${state.link}`)}`} target="_blank" rel="noreferrer">
            Enviar por WhatsApp
          </a>
          <Link href="/app/admin/artistas" className="btn-ghost">Ir a la lista</Link>
        </div>
      </div>
    );
  }
  return (
    <form action={action} className="card grid max-w-3xl gap-4 sm:grid-cols-2">
      <div className="sm:col-span-2">
        <label className="label" htmlFor="artist_name">Nombre artístico, del sello o de la marca</label>
        <input className="input" id="artist_name" name="artist_name" required />
      </div>
      <div>
        <label className="label" htmlFor="email">Email</label>
        <input className="input" id="email" name="email" type="email" required />
      </div>
      <div>
        <label className="label" htmlFor="type">Tipo</label>
        <select className="input" id="type" name="type" defaultValue="independent">
          <option value="independent">Artista independiente</option>
          <option value="manager">Manager</option>
          <option value="label">Sello discográfico</option>
          <option value="brand">Marca</option>
        </select>
      </div>
      <div>
        <label className="label" htmlFor="spotify_url">Spotify</label>
        <input className="input" id="spotify_url" name="spotify_url" type="url" placeholder="https://open.spotify.com/artist/…" />
      </div>
      <div>
        <label className="label" htmlFor="instagram_url">Instagram</label>
        <input className="input" id="instagram_url" name="instagram_url" type="url" placeholder="https://www.instagram.com/…" />
      </div>
      <div>
        <label className="label" htmlFor="tiktok_url">TikTok</label>
        <input className="input" id="tiktok_url" name="tiktok_url" type="url" placeholder="https://www.tiktok.com/@…" />
      </div>
      <div className="sm:col-span-2 border-t border-border pt-4">
        <p className="text-sm font-semibold">Facturación (opcional ahora)</p>
      </div>
      <div>
        <label className="label" htmlFor="fiscal_name">Nombre o razón social</label>
        <input className="input" id="fiscal_name" name="fiscal_name" />
      </div>
      <div>
        <label className="label" htmlFor="fiscal_id">NIF / CIF</label>
        <input className="input" id="fiscal_id" name="fiscal_id" />
      </div>
      <div className="sm:col-span-2">
        <label className="label" htmlFor="fiscal_address">Dirección fiscal</label>
        <input className="input" id="fiscal_address" name="fiscal_address" />
      </div>
      <fieldset className="sm:col-span-2 border-t border-border pt-4">
        <legend className="sr-only">Cómo le damos acceso</legend>
        <p className="text-sm font-semibold">Cómo le damos acceso</p>
        <label className="mt-2 flex items-start gap-2 text-sm">
          <input type="radio" name="access" value="link" defaultChecked className="mt-1" />
          <span>
            <span className="font-medium">Generar un enlace de acceso</span>
            <span className="block text-xs text-muted">Se lo envías tú (WhatsApp, email…). Entra sin contraseña y luego puede fijar una.</span>
          </span>
        </label>
        <label className="mt-2 flex items-start gap-2 text-sm">
          <input type="radio" name="access" value="email" className="mt-1" />
          <span>
            <span className="font-medium">Que Supabase le envíe una invitación por email</span>
            <span className="block text-xs text-muted">Recibe un correo automático para fijar su contraseña.</span>
          </span>
        </label>
      </fieldset>
      <div className="sm:col-span-2 flex items-center gap-3">
        <button className="btn-primary" disabled={pending}>{pending ? "Creando…" : "Crear cuenta"}</button>
        {state.error && <p className="text-sm text-danger">{state.error}</p>}
      </div>
    </form>
  );
}
