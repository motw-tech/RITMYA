"use client";
import { useState } from "react";
import type { StoriesContent, StoryCard } from "@/lib/site-content";
import { Field, MediaPicker, moveItem, NavLinksWarning, numText, numValue, RowTools, SaveBar, useSectionEditor } from "../_shared/editor";

const STAT_LABELS = ["Creadores", "Vídeos", "Views a 30 días", "CPM real"];

const emptyResult = (): StoryCard => ({ kind: "result", title: "", subtitle: "", stats: STAT_LABELS.map((label) => ({ label, value: "" })) });
const emptyReview = (): StoryCard => ({ kind: "review", title: "", subtitle: "", quote: "" });

export function StoriesManager({ initial, hasDraft, version, navLinks }: { initial: StoriesContent; hasDraft: boolean; version: string; navLinks: number }) {
  const ed = useSectionEditor("public.stories", initial, { hasDraft, version });
  const [busy, setBusy] = useState(0);
  const c = ed.value;
  const patch = (p: Partial<StoriesContent>) => ed.set((x) => ({ ...x, ...p }));
  const card = (i: number, p: Partial<StoryCard>) => ed.set((x) => ({ ...x, cards: x.cards.map((k, j) => (j === i ? { ...k, ...p } : k)) }));
  const err = (text: string) => ed.setMsg({ ok: false, text });
  const track = (on: boolean) => setBusy((n) => n + (on ? 1 : -1));

  return (
    <div className="space-y-5">
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={c.enabled} onChange={(e) => patch({ enabled: e.target.checked })} />
        Mostrar esta sección en la home
      </label>
      <NavLinksWarning count={navLinks} hidden={!c.enabled || c.cards.length === 0} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Titular, primera línea">{(p) => <input {...p} className="input" maxLength={80} value={c.title} onChange={(e) => patch({ title: e.target.value })} />}</Field>
        <Field label="Titular, segunda línea (en color)">{(p) => <input {...p} className="input" maxLength={80} value={c.highlight} onChange={(e) => patch({ highlight: e.target.value })} />}</Field>
        <Field label="Frase pequeña">{(p) => <input {...p} className="input" maxLength={160} value={c.subtitle} onChange={(e) => patch({ subtitle: e.target.value })} />}</Field>
        <Field label="Pasa sola cada (ms)" help="0 (recomendado) = quieto; se mueve arrastrando, con las flechas (también del teclado) o al hacer clic en una tarjeta lateral. Con paso automático aparece un botón de pausa.">
          {(p) => <input {...p} type="number" min={0} max={30000} step={500} className="input" value={numText(c.autoplay_ms)} onChange={(e) => patch({ autoplay_ms: numValue(e.target.value) })} />}
        </Field>
      </div>

      <div>
        <p className="label">Tarjetas</p>
        <p className="help mb-3">
          Dos tipos: <strong>Campaña</strong> (portada de la canción + resultados reales) y <strong>Reseña</strong> (foto del creador + su frase). Sin tarjetas, la sección no aparece en la web (abajo ves cómo quedaría).
        </p>
        <div className="space-y-3">
          {c.cards.map((k, i) => (
            <fieldset key={i} className="card grid grid-cols-1 gap-4 p-4 md:grid-cols-[170px_minmax(0,1fr)]">
              <legend className="sr-only">Tarjeta {i + 1}</legend>
              <MediaPicker label={k.kind === "result" ? "Portada" : "Foto"} folder="stories" value={k.image} previewClass="aspect-[1/1.42] w-full rounded-xl object-cover" onChange={(url) => card(i, { image: url })} onError={err} onBusy={track} help="Vertical, aprox. 720×1020 px." />
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Tipo">
                  {(p) => (
                    <select {...p} className="input" value={k.kind} onChange={(e) => card(i, e.target.value === "result" ? { kind: "result", stats: k.stats?.length ? k.stats : emptyResult().stats } : { kind: "review", quote: k.quote ?? "" })}>
                      <option value="result">Campaña (resultados)</option>
                      <option value="review">Reseña de creador</option>
                    </select>
                  )}
                </Field>
                <Field label={k.kind === "result" ? "Artista" : "Nombre del creador"}>{(p) => <input {...p} className="input" maxLength={60} value={k.title} onChange={(e) => card(i, { title: e.target.value })} />}</Field>
                <Field className="sm:col-span-2" label={k.kind === "result" ? "Canción / campaña" : "Quién es (p. ej. “Creadora · 120K views de mediana”)"}>
                  {(p) => <input {...p} className="input" maxLength={80} value={k.subtitle} onChange={(e) => card(i, { subtitle: e.target.value })} />}
                </Field>
                <Field className="sm:col-span-2" label="Texto alternativo de la imagen" help={k.kind === "result" ? "P. ej. “Portada de Canción de Artista”. Vacío = decorativa." : "P. ej. “Foto de Laura”. Vacío = decorativa."}>
                  {(p) => <input {...p} className="input" maxLength={140} value={k.image_alt ?? ""} onChange={(e) => card(i, { image_alt: e.target.value })} />}
                </Field>
                {k.kind === "review" ? (
                  <Field className="sm:col-span-2" label="Frase">{(p) => <textarea {...p} className="input min-h-20" maxLength={300} value={k.quote ?? ""} onChange={(e) => card(i, { quote: e.target.value })} />}</Field>
                ) : (
                  <fieldset className="grid grid-cols-2 gap-3 sm:col-span-2 sm:grid-cols-4">
                    <legend className="label">Cifras</legend>
                    {(k.stats ?? []).map((s, j) => (
                      <div key={j}>
                        <input className="input mb-1 text-xs" maxLength={24} value={s.label} aria-label={`Cifra ${j + 1}: etiqueta`} onChange={(e) => card(i, { stats: (k.stats ?? []).map((t, q) => (q === j ? { ...t, label: e.target.value } : t)) })} placeholder="Etiqueta" />
                        <input className="input" maxLength={16} value={s.value} aria-label={`Cifra ${j + 1}: valor`} onChange={(e) => card(i, { stats: (k.stats ?? []).map((t, q) => (q === j ? { ...t, value: e.target.value } : t)) })} placeholder="Valor" />
                      </div>
                    ))}
                    <p className="help col-span-2 sm:col-span-4">Escribe los valores como quieres que se vean (“1,8M”, “4,2 €”). Las casillas vacías no se muestran.</p>
                  </fieldset>
                )}
                <RowTools i={i} n={c.cards.length} onMove={(d) => ed.set((x) => ({ ...x, cards: moveItem(x.cards, i, d) }))} onRemove={() => ed.set((x) => ({ ...x, cards: x.cards.filter((_, j) => j !== i) }))} />
              </div>
            </fieldset>
          ))}
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" className="btn-secondary text-xs" onClick={() => patch({ cards: [...c.cards, emptyResult()] })} disabled={c.cards.length >= 16}>
            + Añadir campaña
          </button>
          <button type="button" className="btn-secondary text-xs" onClick={() => patch({ cards: [...c.cards, emptyReview()] })} disabled={c.cards.length >= 16}>
            + Añadir reseña
          </button>
        </div>
      </div>
      <SaveBar ed={ed} previewPath="/#historias" busy={busy > 0} />
    </div>
  );
}
