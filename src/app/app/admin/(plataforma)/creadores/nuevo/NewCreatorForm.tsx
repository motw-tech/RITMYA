"use client";
import { useActionState, useState } from "react";
import { createCreator, type NewCreatorState } from "./actions";

export function NewCreatorForm({ scrapingEnabled }: { scrapingEnabled: boolean }) {
  const [state, action, pending] = useActionState(createCreator, {} as NewCreatorState);
  const [measure, setMeasure] = useState(scrapingEnabled);
  return (
    <form action={action} className="card grid max-w-3xl gap-4 sm:grid-cols-2">
      <div>
        <label className="label" htmlFor="full_name">Nombre</label>
        <input className="input" id="full_name" name="full_name" required />
      </div>
      <div>
        <label className="label" htmlFor="email">Email</label>
        <input className="input" id="email" name="email" type="email" required />
      </div>
      <div>
        <label className="label" htmlFor="country">País (código de 2 letras)</label>
        <input className="input" id="country" name="country" defaultValue="ES" maxLength={2} />
      </div>
      <div>
        <label className="label" htmlFor="content_language">Idioma del contenido</label>
        <select className="input" id="content_language" name="content_language" defaultValue="es">
          <option value="es">Español</option><option value="ca">Catalán</option><option value="en">Inglés</option><option value="pt">Portugués</option>
        </select>
      </div>

      <div className="sm:col-span-2 border-t border-border pt-4">
        <p className="text-sm font-semibold">Cuenta principal</p>
      </div>
      <div>
        <label className="label" htmlFor="platform">Plataforma</label>
        <select className="input" id="platform" name="platform" defaultValue="tiktok">
          <option value="tiktok">TikTok</option><option value="instagram">Instagram</option><option value="youtube">YouTube</option>
        </select>
      </div>
      <div>
        <label className="label" htmlFor="handle">Usuario o enlace</label>
        <input className="input" id="handle" name="handle" required placeholder="@usuario" />
      </div>
      {scrapingEnabled && (
        <label className="sm:col-span-2 flex items-center gap-2 text-sm">
          <input type="checkbox" name="measure" checked={measure} onChange={(e) => setMeasure(e.target.checked)} />
          Leer las views de los últimos 30 días automáticamente (tarda hasta un minuto)
        </label>
      )}
      {(!scrapingEnabled || !measure) && (
        <>
          <div>
            <label className="label" htmlFor="followers">Seguidores</label>
            <input className="input" id="followers" name="followers" inputMode="numeric" placeholder="12000" />
          </div>
          <div>
            <label className="label" htmlFor="median_views">Views habituales por vídeo</label>
            <input className="input" id="median_views" name="median_views" inputMode="numeric" placeholder="18000" />
          </div>
        </>
      )}

      <div className="sm:col-span-2 border-t border-border pt-4">
        <p className="text-sm font-semibold">Perfil y precio</p>
      </div>
      <div>
        <label className="label" htmlFor="niches">Nichos (separados por coma)</label>
        <input className="input" id="niches" name="niches" placeholder="humor, lifestyle" />
      </div>
      <div>
        <label className="label" htmlFor="price_eur">Precio por vídeo (€). Vacío = el sugerido</label>
        <input className="input" id="price_eur" name="price_eur" inputMode="numeric" placeholder="90" />
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="accepts_ugc" defaultChecked />
        Acepta campañas UGC de marcas
      </label>
      <div>
        <label className="label" htmlFor="status">Estado</label>
        <select className="input" id="status" name="status" defaultValue="approved">
          <option value="approved">Aprobado (visible para artistas)</option>
          <option value="pending">Pendiente de revisión</option>
        </select>
      </div>
      <div className="sm:col-span-2">
        <label className="label" htmlFor="internal_note">Nota interna</label>
        <textarea className="input min-h-20" id="internal_note" name="internal_note" />
      </div>
      <label className="sm:col-span-2 flex items-center gap-2 text-sm">
        <input type="checkbox" name="invite" defaultChecked />
        Enviar invitación por email para que fije su contraseña
      </label>
      <div className="sm:col-span-2 flex items-center gap-3">
        <button className="btn-primary" disabled={pending}>{pending ? "Creando…" : "Crear creador"}</button>
        {state.error && <p className="text-sm text-danger">{state.error}</p>}
      </div>
    </form>
  );
}
