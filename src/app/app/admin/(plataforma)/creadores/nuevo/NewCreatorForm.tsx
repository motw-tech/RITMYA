"use client";
import Link from "next/link";
import { keepOnSubmit } from "@/lib/keep-form";
import { useActionState, useState } from "react";
import type { ActionState } from "@/lib/action-state";
import { FieldError, FormMsg, fieldA11y } from "@/components/app/FormMsg";
import { COUNTRIES, LANGS, NICHES } from "@/lib/niches";
import { AUDIENCE_COUNTRIES } from "@/lib/pricing";
import { createCreator } from "./actions";

/** Alta manual de creador: los mismos selectores que la ficha y cada error junto a su campo (#168). */
export function NewCreatorForm({ scrapingPlatforms }: { scrapingPlatforms: string[] }) {
  const [state, action, pending] = useActionState(createCreator, {} as ActionState);
  // TikTok se lee con Chartex; Instagram y YouTube, con Apify: la lectura automática depende de la red elegida.
  const [platform, setPlatform] = useState("tiktok");
  const scrapingEnabled = scrapingPlatforms.includes(platform);
  const [measure, setMeasure] = useState(true);
  const [macro, setMacro] = useState(false);
  const f = (name: string) => ({ id: `nc-${name}`, name, ...fieldA11y(state, name) });
  return (
    <form onSubmit={keepOnSubmit(action)} className="card grid max-w-3xl gap-4 sm:grid-cols-2" noValidate>
      <div>
        <label className="label" htmlFor="nc-full_name">Nombre</label>
        <input className="input" {...f("full_name")} required />
        <FieldError state={state} name="full_name" />
      </div>
      <div>
        <label className="label" htmlFor="nc-email">Email</label>
        <input className="input" {...f("email")} type="email" required />
        <FieldError state={state} name="email" />
      </div>
      <div>
        <label className="label" htmlFor="nc-country">País del creador</label>
        <select className="input" {...f("country")} defaultValue="ES">
          {COUNTRIES.map(([c, l]) => (<option key={c} value={c}>{l}</option>))}
        </select>
      </div>
      <div>
        <label className="label" htmlFor="nc-content_language">Idioma del contenido</label>
        <select className="input" {...f("content_language")} defaultValue="es">
          {LANGS.map(([c, l]) => (<option key={c} value={c}>{l}</option>))}
        </select>
      </div>
      <div>
        <label className="label" htmlFor="nc-audience_country">Audiencia principal</label>
        <select className="input" {...f("audience_country")} defaultValue="ES">
          {AUDIENCE_COUNTRIES.map(([c, l]) => (<option key={c} value={c}>{l}</option>))}
        </select>
        <p className="help">Informativa para los artistas: no cambia el precio.</p>
      </div>
      <div>
        <label className="label" htmlFor="nc-birth_date">Fecha de nacimiento</label>
        <input className="input" {...f("birth_date")} type="date" min="1900-01-01" />
        <p className="help">18 años o más. Obligatoria para crearlo aprobado; sin ella no podrá apuntarse a campañas.</p>
        <FieldError state={state} name="birth_date" />
      </div>

      <div className="border-t border-border pt-4 sm:col-span-2">
        <p className="text-sm font-semibold">Cuenta principal</p>
      </div>
      <div>
        <label className="label" htmlFor="nc-platform">Plataforma</label>
        <select className="input" {...f("platform")} value={platform} onChange={(e) => setPlatform(e.target.value)}>
          <option value="tiktok">TikTok</option><option value="instagram">Instagram</option><option value="youtube">YouTube</option>
        </select>
      </div>
      <div>
        <label className="label" htmlFor="nc-handle">Usuario o enlace</label>
        <input className="input" {...f("handle")} required placeholder="@usuario" />
        <FieldError state={state} name="handle" />
      </div>
      {scrapingEnabled && (
        <label className="flex items-center gap-2 text-sm sm:col-span-2" htmlFor="nc-measure">
          <input id="nc-measure" type="checkbox" name="measure" checked={measure} onChange={(e) => setMeasure(e.target.checked)} />
          Leer las views de los últimos 30 días automáticamente (tarda hasta un minuto)
        </label>
      )}
      {(!scrapingEnabled || !measure) && (
        <>
          <div>
            <label className="label" htmlFor="nc-followers">Seguidores</label>
            <input className="input" {...f("followers")} type="number" min={0} step={1} placeholder="12000" />
            <FieldError state={state} name="followers" />
          </div>
          <div>
            <label className="label" htmlFor="nc-median_views">Views habituales por vídeo</label>
            <input className="input" {...f("median_views")} type="number" min={0} step={1} placeholder="18000" />
            <FieldError state={state} name="median_views" />
          </div>
        </>
      )}

      <div className="border-t border-border pt-4 sm:col-span-2">
        <p className="text-sm font-semibold">Perfil y precio</p>
      </div>
      <fieldset className="sm:col-span-2">
        <legend className="label">Tipo de sonidos</legend>
        <div className="flex flex-wrap gap-2">
          {NICHES.map(([k, l]) => (
            <label key={k} className="flex items-center gap-1.5 rounded-full border border-border px-3 py-1 text-xs">
              <input type="checkbox" name="niches" value={k} /> {l}
            </label>
          ))}
        </div>
      </fieldset>
      <div>
        <label className="label" htmlFor="nc-price_eur">Precio por vídeo (€). Vacío = el sugerido</label>
        <input className="input" {...f("price_eur")} type="number" min={1} max={10000} step="1" inputMode="numeric" placeholder="90" />
        <FieldError state={state} name="price_eur" />
      </div>
      <div>
        <label className="label" htmlFor="nc-fixed_price_eur">Precio fijo por vídeo (€, lo que cobra)</label>
        <input className="input" {...f("fixed_price_eur")} type="number" min={1} max={100000} step="1" inputMode="numeric" placeholder="Vacío = según sus views" />
        <p className="help">El mismo en todos los formatos y en todas las campañas, sin depender de sus views: no se negocia. Pide «Ajustar dinero».</p>
        <FieldError state={state} name="fixed_price_eur" />
      </div>
      <div>
        <label className="label" htmlFor="nc-status">Estado</label>
        <select className="input" {...f("status")} defaultValue="pending">
          <option value="pending">Pendiente de revisión</option>
          <option value="approved">Aprobado (visible para artistas)</option>
          <option value="onboarding">Que haga el alta él (sin revisión)</option>
        </select>
        <p className="help">«Que haga el alta él»: le llega la invitación, completa el alta (datos, cuentas, edad) y sigue adelante salga lo que salga en sus cifras. Al terminarla queda aprobado.</p>
        <FieldError state={state} name="status" />
      </div>
      <label className="flex items-center gap-2 text-sm" htmlFor="nc-ugc">
        <input id="nc-ugc" type="checkbox" name="accepts_ugc" defaultChecked />
        Acepta campañas UGC de marcas
      </label>
      <label className="flex items-start gap-2 text-sm sm:col-span-2" htmlFor="nc-content">
        <input id="nc-content" type="checkbox" name="content_creator" className="mt-0.5" />
        <span>
          <span className="font-medium">Es creador de contenido</span>
          <span className="block text-xs text-muted">Habla de música (no hace trends). Queda marcado para las campañas de «Creadores de contenido» (hoy «Pronto» para los artistas).</span>
        </span>
      </label>
      <label className="flex items-start gap-2 text-sm sm:col-span-2" htmlFor="nc-macro">
        <input id="nc-macro" type="checkbox" name="macro" className="mt-0.5" checked={macro} onChange={(e) => setMacro(e.target.checked)} />
        <span>
          <span className="font-medium">Es macroinfluencer</span>
          <span className="block text-xs text-muted">Precio fijo por vídeo pactado con Ritmya. Los artistas lo ven en «Macroinfluencers» y le proponen colaboraciones aparte de las campañas normales.</span>
        </span>
      </label>
      {macro && (
        <>
          <div>
            <label className="label" htmlFor="nc-macro_price_eur">Precio fijo por vídeo (€, lo que cobra)</label>
            <input className="input" type="number" step="1" min={1} required {...f("macro_price_eur")} />
            <FieldError state={state} name="macro_price_eur" />
          </div>
          <div>
            <label className="label" htmlFor="nc-macro_fee_pct">Comisión especial (%)</label>
            <input className="input" type="number" step="0.5" min={0} max={50} placeholder="Vacío = la general" {...f("macro_fee_pct")} />
            <FieldError state={state} name="macro_fee_pct" />
          </div>
        </>
      )}
      <div className="sm:col-span-2">
        <label className="label" htmlFor="nc-internal_note">Nota interna</label>
        <textarea className="input min-h-20" {...f("internal_note")} />
      </div>
      <label className="flex items-center gap-2 text-sm sm:col-span-2" htmlFor="nc-invite">
        <input id="nc-invite" type="checkbox" name="invite" defaultChecked />
        Enviar invitación por email para que fije su contraseña
      </label>
      <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
        <button className="btn-primary" disabled={pending}>{pending ? "Creando…" : "Crear creador"}</button>
        <FormMsg state={state} />
        {state.id && <Link href={`/app/admin/creadores/${state.id}`} className="btn-secondary text-xs">Ir a su ficha</Link>}
      </div>
    </form>
  );
}
