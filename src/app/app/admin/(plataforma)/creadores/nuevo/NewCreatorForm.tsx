"use client";
import Link from "next/link";
import { keepOnSubmit } from "@/lib/keep-form";
import { useActionState, useState, type ReactNode } from "react";
import type { ActionState } from "@/lib/action-state";
import { FieldError, FormMsg, fieldA11y } from "@/components/app/FormMsg";
import { TierRangesPreview } from "@/components/app/TierRangesPreview";
import { COUNTRIES, LANGS, NICHES } from "@/lib/niches";
import { AUDIENCE_COUNTRIES } from "@/lib/pricing";
import { createCreator } from "./actions";

/** Bloque del formulario con su título (21/12/2026: alta más limpia, por secciones y con poco texto). */
function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="grid gap-4 border-t border-border pt-5 first:border-t-0 first:pt-0 sm:grid-cols-2">
      <legend className="mb-1 text-sm font-semibold sm:col-span-2">{title}</legend>
      {children}
    </fieldset>
  );
}

/**
 * Alta manual de creador: los mismos selectores que la ficha y cada error junto a su campo (#168).
 * Un solo precio (21/12/2026): el precio fijo por vídeo ya no existe; junto al campo se ven los rangos de los tres formatos.
 */
export function NewCreatorForm({ scrapingPlatforms }: { scrapingPlatforms: string[] }) {
  const [state, action, pending] = useActionState(createCreator, {} as ActionState);
  // TikTok se lee con Chartex; Instagram y YouTube, con Apify: la lectura automática depende de la red elegida.
  const [platform, setPlatform] = useState("tiktok");
  const scrapingEnabled = scrapingPlatforms.includes(platform);
  const [measure, setMeasure] = useState(true);
  const [median, setMedian] = useState("");
  const [macro, setMacro] = useState(false);
  const [content, setContent] = useState(false);
  const manual = !scrapingEnabled || !measure;
  const f = (name: string) => ({ id: `nc-${name}`, name, ...fieldA11y(state, name) });
  return (
    <form onSubmit={keepOnSubmit(action)} className="card grid max-w-3xl gap-6" noValidate>
      <Section title="Datos">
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
          <label className="label" htmlFor="nc-country">País</label>
          <select className="input" {...f("country")} defaultValue="ES">
            {COUNTRIES.map(([c, l]) => (<option key={c} value={c}>{l}</option>))}
          </select>
          <FieldError state={state} name="country" />
        </div>
        <div>
          <label className="label" htmlFor="nc-content_language">Idioma del contenido</label>
          <select className="input" {...f("content_language")} defaultValue="es">
            {LANGS.map(([c, l]) => (<option key={c} value={c}>{l}</option>))}
          </select>
          <FieldError state={state} name="content_language" />
        </div>
        <div>
          <label className="label" htmlFor="nc-audience_country">Audiencia principal</label>
          <select className="input" {...f("audience_country")} defaultValue="ES">
            {AUDIENCE_COUNTRIES.map(([c, l]) => (<option key={c} value={c}>{l}</option>))}
          </select>
          <FieldError state={state} name="audience_country" />
        </div>
        <div>
          <label className="label" htmlFor="nc-birth_date">Fecha de nacimiento</label>
          <input className="input" {...f("birth_date")} type="date" min="1900-01-01" />
          <FieldError state={state} name="birth_date" />
        </div>
        <fieldset className="sm:col-span-2">
          <legend className="label">Tipo de sonidos</legend>
          <div className="flex flex-wrap gap-1.5">
            {NICHES.map(([k, l]) => (
              <label key={k} className="flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1 text-xs">
                <input type="checkbox" name="niches" value={k} /> {l}
              </label>
            ))}
          </div>
        </fieldset>
      </Section>

      <Section title="Cuenta principal">
        <div>
          <label className="label" htmlFor="nc-platform">Red</label>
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
            Medir sus views automáticamente
          </label>
        )}
        {manual && (
          <>
            <div>
              <label className="label" htmlFor="nc-followers">Seguidores</label>
              <input className="input" {...f("followers")} type="number" min={0} step={1} placeholder="12000" />
              <FieldError state={state} name="followers" />
            </div>
            <div>
              <label className="label" htmlFor="nc-median_views">Mediana de views</label>
              <input className="input" {...f("median_views")} type="number" min={0} step={1} placeholder="18000" value={median} onChange={(e) => setMedian(e.target.value)} />
              <FieldError state={state} name="median_views" />
            </div>
          </>
        )}
      </Section>

      <Section title="Precio">
        <div>
          <label className="label" htmlFor="nc-price_eur">Precio por vídeo (€)</label>
          <input className="input" {...f("price_eur")} type="number" min={1} max={10000} step="1" inputMode="numeric" placeholder="Vacío = el calculado" />
          <FieldError state={state} name="price_eur" />
        </div>
        <div>
          <p className="label">Puede pedir</p>
          <TierRangesPreview median={manual && median !== "" ? Number(median) : null} empty={manual ? "Escribe su mediana de views para ver los rangos." : "Los rangos salen al medir sus views."} />
        </div>
      </Section>

      <Section title="Alta">
        <div>
          <label className="label" htmlFor="nc-status">Estado</label>
          <select className="input" {...f("status")} defaultValue="pending">
            <option value="pending">Pendiente de revisión</option>
            <option value="approved">Aprobado</option>
            <option value="onboarding">Que complete él el alta</option>
          </select>
          <FieldError state={state} name="status" />
        </div>
        <div className="grid content-end gap-2 text-sm">
          <label className="flex items-center gap-2" htmlFor="nc-invite">
            <input id="nc-invite" type="checkbox" name="invite" defaultChecked /> Enviarle la invitación por email
          </label>
          <label className="flex items-center gap-2" htmlFor="nc-ugc">
            <input id="nc-ugc" type="checkbox" name="accepts_ugc" defaultChecked /> Acepta campañas UGC
          </label>
          <label className="flex items-center gap-2" htmlFor="nc-content">
            <input id="nc-content" type="checkbox" name="content_creator" checked={content} onChange={(e) => setContent(e.target.checked)} /> Creador de contenido
          </label>
          <label className="flex items-center gap-2" htmlFor="nc-macro">
            <input id="nc-macro" type="checkbox" name="macro" checked={macro} onChange={(e) => setMacro(e.target.checked)} /> Macroinfluencer
          </label>
        </div>
        {content && (
          <div>
            <label className="label" htmlFor="nc-fixed_price_eur">Precio de colaboración de contenido (€)</label>
            <input className="input" type="number" step="1" min={1} required {...f("fixed_price_eur")} />
            <p className="help">Lo que cobra por vídeo en las colaboraciones de música. No cambia sus rangos en campañas.</p>
            <FieldError state={state} name="fixed_price_eur" />
          </div>
        )}
        {macro && (
          <>
            <div>
              <label className="label" htmlFor="nc-macro_price_eur">Precio macro por vídeo (€)</label>
              <input className="input" type="number" step="1" min={1} required {...f("macro_price_eur")} />
              <FieldError state={state} name="macro_price_eur" />
            </div>
            <div>
              <label className="label" htmlFor="nc-macro_fee_pct">Comisión macro (%)</label>
              <input className="input" type="number" step="0.5" min={0} max={50} placeholder="Vacío = la general" {...f("macro_fee_pct")} />
              <FieldError state={state} name="macro_fee_pct" />
            </div>
          </>
        )}
        <div className="sm:col-span-2">
          <label className="label" htmlFor="nc-internal_note">Nota interna</label>
          <textarea className="input min-h-16" {...f("internal_note")} />
        </div>
      </Section>

      <div className="flex flex-wrap items-center gap-3">
        <button className="btn-primary" disabled={pending}>{pending ? "Creando…" : "Crear creador"}</button>
        <FormMsg state={state} />
        {state.id && <Link href={`/app/admin/creadores/${state.id}`} className="btn-secondary text-xs">Ir a su ficha</Link>}
      </div>
    </form>
  );
}
