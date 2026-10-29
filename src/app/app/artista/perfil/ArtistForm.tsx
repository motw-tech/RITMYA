"use client";
import { useActionState } from "react";
import { saveArtist, type ArtistState } from "./actions";

export interface ArtistInput {
  artist_name: string;
  type: "independent" | "manager" | "label" | "brand";
  spotify_url: string;
  instagram_url: string;
  tiktok_url: string;
  fiscal_name: string;
  fiscal_id: string;
  fiscal_address: string;
}

export function ArtistForm({ initial }: { initial: ArtistInput }) {
  const [state, action, pending] = useActionState(saveArtist, {} as ArtistState);
  return (
    <form action={action} className="grid gap-4 sm:grid-cols-2">
      <div className="sm:col-span-2">
        <label className="label" htmlFor="artist_name">Nombre artístico, del sello o de la marca</label>
        <input className="input" id="artist_name" name="artist_name" defaultValue={initial.artist_name} required />
      </div>
      <div>
        <label className="label" htmlFor="type">Tipo</label>
        <select className="input" id="type" name="type" defaultValue={initial.type}>
          <option value="independent">Artista independiente</option>
          <option value="manager">Manager</option>
          <option value="label">Sello discográfico</option>
          <option value="brand">Marca</option>
        </select>
      </div>
      <div>
        <label className="label" htmlFor="spotify_url">Spotify</label>
        <input className="input" id="spotify_url" name="spotify_url" type="url" defaultValue={initial.spotify_url} placeholder="https://open.spotify.com/artist/…" />
      </div>
      <div>
        <label className="label" htmlFor="instagram_url">Instagram</label>
        <input className="input" id="instagram_url" name="instagram_url" type="url" defaultValue={initial.instagram_url} placeholder="https://www.instagram.com/…" />
      </div>
      <div>
        <label className="label" htmlFor="tiktok_url">TikTok</label>
        <input className="input" id="tiktok_url" name="tiktok_url" type="url" defaultValue={initial.tiktok_url} placeholder="https://www.tiktok.com/@…" />
      </div>
      <div className="sm:col-span-2 mt-2 border-t border-border pt-4">
        <p className="text-sm font-semibold">Facturación</p>
        <p className="help">Necesario para emitir la factura de cada campaña.</p>
      </div>
      <div>
        <label className="label" htmlFor="fiscal_name">Nombre o razón social</label>
        <input className="input" id="fiscal_name" name="fiscal_name" defaultValue={initial.fiscal_name} />
      </div>
      <div>
        <label className="label" htmlFor="fiscal_id">NIF / CIF</label>
        <input className="input" id="fiscal_id" name="fiscal_id" defaultValue={initial.fiscal_id} />
      </div>
      <div className="sm:col-span-2">
        <label className="label" htmlFor="fiscal_address">Dirección fiscal</label>
        <input className="input" id="fiscal_address" name="fiscal_address" defaultValue={initial.fiscal_address} />
      </div>
      <div className="sm:col-span-2 flex items-center gap-3">
        <button className="btn-primary" disabled={pending}>
          {pending ? "Guardando…" : "Guardar"}
        </button>
        {state.error && <p className="text-sm text-danger">{state.error}</p>}
        {state.ok && <p className="text-sm text-ok">Guardado.</p>}
      </div>
    </form>
  );
}
