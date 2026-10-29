"use client";
import { useActionState } from "react";
import { createArtist, type NewArtistState } from "./actions";

export function NewArtistForm() {
  const [state, action, pending] = useActionState(createArtist, {} as NewArtistState);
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
      <label className="sm:col-span-2 flex items-center gap-2 text-sm">
        <input type="checkbox" name="invite" defaultChecked />
        Enviar invitación por email para que fije su contraseña
      </label>
      <div className="sm:col-span-2 flex items-center gap-3">
        <button className="btn-primary" disabled={pending}>{pending ? "Creando…" : "Crear"}</button>
        {state.error && <p className="text-sm text-danger">{state.error}</p>}
      </div>
    </form>
  );
}
