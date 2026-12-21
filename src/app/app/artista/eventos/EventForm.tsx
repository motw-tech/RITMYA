"use client";
import { keepOnSubmit } from "@/lib/keep-form";
import Link from "next/link";
import { useActionState } from "react";
import type { EventRow } from "@/lib/database.types";
import { EVENT_BUDGET_EUR, EVENT_CONTENT_TYPES, EVENT_KINDS, EVENT_LIMITS, isoToMadridLocal, MIN_EVENT_DESCRIPTION } from "@/lib/events";
import { formatEurInput } from "@/lib/money-input";
import { saveEventOrg, type EventFormState } from "./actions";
import { READ_ONLY_HINT, usePanel } from "../PanelContext";

/**
 * Formulario de evento de la organización: mismos límites que el servidor y la base de datos (EVENT_LIMITS). Se guarda
 * como borrador o se envía a revisión de Ritmya. Las fechas van en hora de España.
 */
export function EventForm({ orgId, event }: { orgId: string; event?: EventRow }) {
  const { readOnly } = usePanel();
  const [state, action, pending] = useActionState<EventFormState, FormData>(saveEventOrg, {});
  const back = event ? `/app/artista/eventos/${event.id}` : "/app/artista/eventos";
  return (
    <form onSubmit={keepOnSubmit(action)} className="grid gap-4 sm:grid-cols-2" aria-describedby="event-form-help">
      {readOnly && (
        <p role="note" className="rounded-lg border border-border bg-foreground/[0.03] px-3 py-2 text-sm sm:col-span-2">
          <strong>Modo vista: solo lectura.</strong> Estás viendo el panel de la organización desde el admin, así que no se puede rellenar ni guardar. Para crear un evento, entra con la cuenta de la organización.
        </p>
      )}
      <fieldset disabled={readOnly || pending} className="contents">
        <input type="hidden" name="org_id" value={orgId} />
        {event && <input type="hidden" name="id" value={event.id} />}
        <div className="sm:col-span-2">
          <label className="label" htmlFor="ev-title">Título</label>
          <input className="input" id="ev-title" name="title" required minLength={2} maxLength={EVENT_LIMITS.title} defaultValue={event?.title ?? ""} placeholder="Grabación del videoclip con…" />
        </div>
        <div>
          <label className="label" htmlFor="ev-kind">Tipo</label>
          <select className="input" id="ev-kind" name="kind" defaultValue={event?.kind ?? "listening_party"}>
            {EVENT_KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="ev-budget">Presupuesto</label>
          <input className="input" id="ev-budget" name="budget_eur" type="text" inputMode="decimal" autoComplete="off" defaultValue={event?.budget_cents != null ? formatEurInput(event.budget_cents / 100) : ""} placeholder="€" aria-describedby="ev-budget-help" />
          <p id="ev-budget-help" className="help">Lo que quieres invertir en el evento (de {EVENT_BUDGET_EUR.min} € en adelante). No se cobra ahora: con esto Ritmya te propone cómo activarlo. Los creadores no lo ven.</p>
        </div>
        <fieldset className="sm:col-span-2">
          <legend className="label">Qué contenido buscas</legend>
          <div className="flex flex-wrap gap-2">
            {EVENT_CONTENT_TYPES.map((c) => (
              <label key={c.value} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-border px-3 text-sm">
                <input type="checkbox" name="content_types" value={c.value} defaultChecked={event?.content_types?.includes(c.value) ?? false} />
                {c.label}
              </label>
            ))}
          </div>
          <p className="help">Marca uno o varios.</p>
        </fieldset>
        <div>
          <label className="label" htmlFor="ev-spots">Plazas</label>
          <input className="input" id="ev-spots" name="spots" type="number" inputMode="numeric" required min={1} max={EVENT_LIMITS.maxSpots} step={1} defaultValue={event?.spots ?? ""} aria-describedby="ev-spots-help" />
          <p id="ev-spots-help" className="help">Cuántos creadores pueden ir. No se acepta a nadie más cuando se llenan.</p>
        </div>
        <div>
          <label className="label" htmlFor="ev-city">Ciudad</label>
          <input className="input" id="ev-city" name="city" required minLength={2} maxLength={EVENT_LIMITS.city} defaultValue={event?.city ?? ""} placeholder="Madrid" />
        </div>
        <div>
          <label className="label" htmlFor="ev-venue">Lugar</label>
          <input className="input" id="ev-venue" name="venue" required minLength={2} maxLength={EVENT_LIMITS.venue} defaultValue={event?.venue ?? ""} placeholder="Sala, estudio o dirección" />
        </div>
        <div>
          <label className="label" htmlFor="ev-starts">Fecha y hora del evento</label>
          <input className="input" id="ev-starts" name="starts_at" type="datetime-local" required defaultValue={isoToMadridLocal(event?.starts_at)} aria-describedby="ev-tz" />
        </div>
        <div>
          <label className="label" htmlFor="ev-apply">Fecha límite para apuntarse</label>
          <input className="input" id="ev-apply" name="apply_by" type="datetime-local" required defaultValue={isoToMadridLocal(event?.apply_by)} aria-describedby="ev-tz" />
        </div>
        <p id="ev-tz" className="help sm:col-span-2">Hora de España (Madrid). La fecha límite no puede ser posterior al evento.</p>
        <div className="sm:col-span-2">
          <label className="label" htmlFor="ev-desc">Descripción</label>
          <textarea className="input min-h-32" id="ev-desc" name="description" maxLength={EVENT_LIMITS.description} defaultValue={event?.description ?? ""} placeholder="Qué es y qué harán los creadores. Por ejemplo: sale el álbum de Ami y buscamos creadores de Madrid para grabar con ella." aria-describedby="ev-desc-help" />
          <p id="ev-desc-help" className="help">Mínimo {MIN_EVENT_DESCRIPTION} caracteres para enviarlo a revisión.</p>
        </div>
        <div className="sm:col-span-2">
          <label className="label" htmlFor="ev-req">Requisitos (opcional)</label>
          <textarea className="input min-h-20" id="ev-req" name="requirements" maxLength={EVENT_LIMITS.requirements} defaultValue={event?.requirements ?? ""} placeholder="Mayor de 18, publicar una story desde el evento, llegar a las 18:00…" />
        </div>
        <div className="sm:col-span-2">
          <label className="label" htmlFor="ev-image">Imagen (URL de imagen o GIF, opcional)</label>
          <input className="input" id="ev-image" name="image_url" maxLength={EVENT_LIMITS.image_url} defaultValue={event?.image_url ?? ""} placeholder="https://…" inputMode="url" />
        </div>
      </fieldset>
      <p id="event-form-help" className="text-xs text-muted sm:col-span-2">
        Al enviarlo, Ritmya recibe el aviso y vemos cómo activarlo contigo (influencers, TikTok o con el artista). Los creadores no lo ven hasta que lo publiquemos. Te avisamos en el panel y por email.
      </p>
      <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
        <button className="btn-primary min-h-11" name="intent" value="submit" disabled={readOnly || pending} aria-busy={pending}>{pending ? "Guardando…" : "Lanzar evento"}</button>
        <button className="btn-secondary min-h-11" name="intent" value="draft" disabled={readOnly || pending}>Guardar borrador</button>
        <Link href={back} className="btn-ghost min-h-11">Cancelar</Link>
        {readOnly && <p className="text-xs text-muted">{READ_ONLY_HINT}.</p>}
        {state.error && <p role="alert" className="text-sm text-danger">{state.error}</p>}
        {state.ok && <p role="status" className="text-sm text-ok">{state.info ?? "Guardado."}</p>}
      </div>
    </form>
  );
}
