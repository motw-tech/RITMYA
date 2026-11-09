"use client";
import { useState } from "react";
import type { ShowcaseContent } from "@/lib/site-content";
import { Field, MediaPicker, moveItem, NavLinksWarning, RowTools, SaveBar, useSectionEditor } from "../_shared/editor";

export function ShowcaseManager({ initial, hasDraft, version, navLinks }: { initial: ShowcaseContent; hasDraft: boolean; version: string; navLinks: number }) {
  const ed = useSectionEditor("public.showcase", initial, { hasDraft, version });
  const [busy, setBusy] = useState(0);
  const c = ed.value;
  const f = (k: keyof ShowcaseContent) => ({ value: String(c[k] ?? ""), onChange: (e: React.ChangeEvent<HTMLInputElement>) => ed.set((x) => ({ ...x, [k]: e.target.value })) });
  const card = (i: number, p: Partial<ShowcaseContent["cards"][number]>) => ed.set((x) => ({ ...x, cards: x.cards.map((r, k) => (k === i ? { ...r, ...p } : r)) }));
  const err = (text: string) => ed.setMsg({ ok: false, text });
  const track = (on: boolean) => setBusy((n) => n + (on ? 1 : -1));

  return (
    <div className="space-y-5">
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={c.enabled} onChange={(e) => ed.set((x) => ({ ...x, enabled: e.target.checked }))} />
        Mostrar esta sección en la home
      </label>
      <NavLinksWarning count={navLinks} hidden={!c.enabled || c.cards.length === 0} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Titular, primera línea">{(p) => <input {...p} className="input" maxLength={120} {...f("title")} placeholder="Ritmya con los mejores" />}</Field>
        <Field label="Titular, segunda línea (en color)">{(p) => <input {...p} className="input" maxLength={120} {...f("highlight")} placeholder="artistas y creadores." />}</Field>
        <Field className="sm:col-span-2" label="Frase pequeña">{(p) => <input {...p} className="input" maxLength={200} {...f("subtitle")} placeholder="Únete y empieza a ganar" />}</Field>
      </div>

      <div>
        <p className="label">Tarjetas del carrusel</p>
        <p className="help mb-3">Artistas, creadores, sellos o marcas reales con los que trabajas. Sin tarjetas, la sección no aparece en la web (abajo ves cómo quedaría).</p>
        <div className="space-y-3">
          {c.cards.map((row, i) => (
            <fieldset key={i} className="card grid grid-cols-1 gap-4 p-4 md:grid-cols-[200px_minmax(0,1fr)]">
              <legend className="sr-only">Tarjeta {i + 1}</legend>
              <div className="space-y-3">
                <MediaPicker label="Imagen" folder="showcase" value={row.image} previewClass="aspect-[360/260] w-full rounded-xl object-cover" onChange={(url) => card(i, { image: url })} onError={err} onBusy={track} help="Horizontal, aprox. 720×520 px." />
                <MediaPicker label="Avatar (opcional)" folder="showcase" value={row.avatar} previewClass="h-9 w-9 rounded-full object-cover" onChange={(url) => card(i, { avatar: url })} onError={err} onBusy={track} />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Nombre">{(p) => <input {...p} className="input" maxLength={60} value={row.name} onChange={(e) => card(i, { name: e.target.value })} placeholder="Nombre del artista o creador" />}</Field>
                <Field label="Tipo">{(p) => <input {...p} className="input" maxLength={40} value={row.role} onChange={(e) => card(i, { role: e.target.value })} placeholder="Artista · Creador · Sello · Marca" />}</Field>
                <Field className="sm:col-span-2" label="Texto alternativo de la imagen" help="Qué se ve (p. ej. “Foto de Laura cantando en directo”). Vacío = imagen decorativa.">
                  {(p) => <input {...p} className="input" maxLength={140} value={row.image_alt ?? ""} onChange={(e) => card(i, { image_alt: e.target.value })} />}
                </Field>
                <RowTools i={i} n={c.cards.length} onMove={(d) => ed.set((x) => ({ ...x, cards: moveItem(x.cards, i, d) }))} onRemove={() => ed.set((x) => ({ ...x, cards: x.cards.filter((_, k) => k !== i) }))} />
              </div>
            </fieldset>
          ))}
        </div>
        <button type="button" className="btn-secondary mt-3 text-xs" onClick={() => ed.set((x) => ({ ...x, cards: [...x.cards, { name: "", role: "" }] }))} disabled={c.cards.length >= 24}>
          + Añadir tarjeta
        </button>
      </div>

      <div>
        <p className="label">Debajo del carrusel</p>
        <p className="help mb-3">Con 4 o más tarjetas el carrusel va en dos filas en sentidos opuestos. La valoración solo se muestra si enlazas su fuente (p. ej. tus reseñas de Google o Trustpilot).</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Valoración (opcional)">{(p) => <input {...p} className="input" maxLength={80} {...f("rating")} placeholder="4,7 · 125 opiniones en Google" />}</Field>
          <Field label="Enlace a la fuente de la valoración">{(p) => <input {...p} type="url" className="input font-mono text-xs" maxLength={300} {...f("rating_url")} placeholder="https://" />}</Field>
          <Field className="sm:col-span-2" label="Frase">{(p) => <input {...p} className="input" maxLength={200} {...f("tagline")} />}</Field>
          <Field label="Botón principal, texto">{(p) => <input {...p} className="input" maxLength={60} {...f("primary_label")} />}</Field>
          <Field label="Botón principal, enlace">{(p) => <input {...p} className="input font-mono text-xs" maxLength={300} {...f("primary_href")} />}</Field>
          <Field label="Botón secundario, texto" help="Vacío = sin botón.">{(p) => <input {...p} className="input" maxLength={60} {...f("secondary_label")} />}</Field>
          <Field label="Botón secundario, enlace">{(p) => <input {...p} className="input font-mono text-xs" maxLength={300} {...f("secondary_href")} />}</Field>
        </div>
      </div>
      <SaveBar ed={ed} previewPath="/#creadores" busy={busy > 0} />
    </div>
  );
}
