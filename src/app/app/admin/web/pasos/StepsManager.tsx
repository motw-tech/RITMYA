"use client";
import { useState } from "react";
import { STEP_TEXT_MAX, STEP_TEXT_RECOMMENDED, STEPS_MAX, type StepItem, type StepsContent, type StepVisual } from "@/lib/site-content";
import { Counter, Field, MediaPicker, moveItem, NavLinksWarning, numText, numValue, RowTools, SaveBar, useSectionEditor } from "../_shared/editor";

const VISUALS: { value: StepVisual; label: string }[] = [
  { value: "clock", label: "Reloj (rapidez)" },
  { value: "earnings", label: "Slider de ganancias según views" },
  { value: "payment", label: "Móvil con notificación de vídeo aprobado" },
  { value: "image", label: "Imagen propia" },
  { value: "none", label: "Sin ilustración" },
];

export function StepsManager({ initial, hasDraft, version, navLinks, pricingNote }: { initial: StepsContent; hasDraft: boolean; version: string; navLinks: number; pricingNote: string }) {
  const ed = useSectionEditor("public.steps", initial, {
    hasDraft,
    version,
    // La imagen solo se guarda en los pasos con ilustración "Imagen propia" (así se borra del bucket si cambias de ilustración).
    toPayload: (v) => ({ ...v, steps: v.steps.map((s) => (s.visual === "image" ? s : { ...s, image: undefined, image_alt: undefined })), payment: { ...v.payment, messages: v.payment.messages.map((m) => m.trim()).filter(Boolean) } }),
  });
  const [busy, setBusy] = useState(0);
  const c = ed.value;
  const patch = (p: Partial<StepsContent>) => ed.set((x) => ({ ...x, ...p }));
  const step = (i: number, p: Partial<StepItem>) => ed.set((x) => ({ ...x, steps: x.steps.map((s, k) => (k === i ? { ...s, ...p } : s)) }));
  const earn = (p: Partial<StepsContent["earnings"]>) => ed.set((x) => ({ ...x, earnings: { ...x.earnings, ...p } }));
  const pay = (p: Partial<StepsContent["payment"]>) => ed.set((x) => ({ ...x, payment: { ...x.payment, ...p } }));
  const err = (text: string) => ed.setMsg({ ok: false, text });
  const track = (on: boolean) => setBusy((n) => n + (on ? 1 : -1));

  return (
    <div className="space-y-6">
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={c.enabled} onChange={(e) => patch({ enabled: e.target.checked })} />
        Mostrar esta sección en la home
      </label>
      <NavLinksWarning count={navLinks} hidden={!c.enabled || c.steps.length === 0} />

      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Texto pequeño (con icono)">{(p) => <input {...p} className="input" maxLength={80} value={c.eyebrow} onChange={(e) => patch({ eyebrow: e.target.value })} placeholder="¿Cómo funciona?" />}</Field>
        <Field label="Titular, primera línea">{(p) => <input {...p} className="input" maxLength={80} value={c.title} onChange={(e) => patch({ title: e.target.value })} placeholder="Empieza a ganar" />}</Field>
        <Field label="Titular, segunda línea (en color)">{(p) => <input {...p} className="input" maxLength={80} value={c.highlight} onChange={(e) => patch({ highlight: e.target.value })} placeholder="paso a paso" />}</Field>
      </div>

      <div>
        <p className="label">Pasos (1 a 4)</p>
        <div className="mt-2 space-y-3">
          {c.steps.map((s, i) => (
            <fieldset key={i} className="card grid gap-3 p-4 sm:grid-cols-2">
              <legend className="sr-only">Paso {i + 1}</legend>
              <Field label={`Título del paso ${i + 1}`}>{(p) => <input {...p} className="input" maxLength={60} value={s.title} onChange={(e) => step(i, { title: e.target.value })} />}</Field>
              <Field label="Ilustración">
                {(p) => (
                  <select {...p} className="input" value={s.visual} onChange={(e) => step(i, { visual: e.target.value as StepVisual })}>
                    {VISUALS.map((v) => (
                      <option key={v.value} value={v.value}>
                        {v.label}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
              <Field
                className="sm:col-span-2"
                label={
                  <>
                    Texto <Counter value={s.text} max={STEP_TEXT_MAX} recommended={STEP_TEXT_RECOMMENDED} />
                  </>
                }
                help={`Recomendado: hasta ${STEP_TEXT_RECOMMENDED} caracteres para que la tarjeta no crezca mucho.`}
              >
                {(p) => <textarea {...p} className="input min-h-16" maxLength={STEP_TEXT_MAX} value={s.text} onChange={(e) => step(i, { text: e.target.value })} />}
              </Field>
              {s.visual === "image" && (
                <>
                  <MediaPicker label="Imagen" folder="steps" value={s.image} onChange={(url) => step(i, { image: url })} onError={err} onBusy={track} help="Se coloca abajo de la tarjeta; mejor con fondo transparente (png)." />
                  <Field label="Texto alternativo" help="Vacío = imagen decorativa.">{(p) => <input {...p} className="input" maxLength={140} value={s.image_alt ?? ""} onChange={(e) => step(i, { image_alt: e.target.value })} />}</Field>
                </>
              )}
              <RowTools i={i} n={c.steps.length} onMove={(d) => ed.set((x) => ({ ...x, steps: moveItem(x.steps, i, d) }))} onRemove={() => ed.set((x) => ({ ...x, steps: x.steps.filter((_, k) => k !== i) }))} removeDisabled={c.steps.length <= 1} />
            </fieldset>
          ))}
        </div>
        <button type="button" className="btn-secondary mt-3 text-xs" onClick={() => patch({ steps: [...c.steps, { title: "", text: "", visual: "none" }] })} disabled={c.steps.length >= STEPS_MAX}>
          + Añadir paso
        </button>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <fieldset className="card p-4">
          <legend className="font-semibold">Slider de ganancias</legend>
          <p className="help mb-3">El visitante mueve la mediana de views y ve su precio por vídeo con la regla real del alta de creadores: {pricingNote} (se cambia en Admin → Parámetros).</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field className="sm:col-span-2" label="Nombre del creador de ejemplo">{(p) => <input {...p} className="input" maxLength={60} value={c.earnings.creator_name} onChange={(e) => earn({ creator_name: e.target.value })} />}</Field>
            <div className="sm:col-span-2">
              <MediaPicker label="Foto del creador (opcional)" folder="steps" value={c.earnings.creator_avatar} onChange={(url) => earn({ creator_avatar: url })} onError={err} onBusy={track} />
            </div>
            <Field label="Tope de views del slider">
              {(p) => <input {...p} type="number" min={1000} max={100000000} step={1000} className="input" value={numText(c.earnings.max_views)} onChange={(e) => earn({ max_views: numValue(e.target.value) })} />}
            </Field>
            <Field label="Views iniciales" help="No puede superar el tope.">
              {(p) => <input {...p} type="number" min={0} max={Number.isFinite(c.earnings.max_views) ? c.earnings.max_views : undefined} step={1000} className="input" value={numText(c.earnings.start_views)} onChange={(e) => earn({ start_views: numValue(e.target.value) })} />}
            </Field>
            <Field className="sm:col-span-2" label="Frase bajo el precio">{(p) => <input {...p} className="input" maxLength={160} value={c.earnings.note} onChange={(e) => earn({ note: e.target.value })} />}</Field>
          </div>
        </fieldset>
        <fieldset className="card p-4">
          <legend className="font-semibold">Notificación de vídeo aprobado</legend>
          <p className="help mb-3">Las notificaciones que entran y salen en el móvil del paso de cobro (ilustración).</p>
          <div className="grid gap-3">
            <Field label="Nombre de la app">{(p) => <input {...p} className="input" maxLength={40} value={c.payment.app_name} onChange={(e) => pay({ app_name: e.target.value })} />}</Field>
            <Field label="Mensajes (uno por línea; se van alternando)" help="Importes variados: pequeños (200–300 €), medios (600–900 €) y grandes.">
              {(p) => <textarea {...p} className="input min-h-28" value={c.payment.messages.join("\n")} onChange={(e) => pay({ messages: e.target.value.split("\n") })} />}
            </Field>
            <Field label="Hora">{(p) => <input {...p} className="input" maxLength={30} value={c.payment.time} onChange={(e) => pay({ time: e.target.value })} placeholder="Ahora" />}</Field>
          </div>
        </fieldset>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Botón final, texto" help="Vacío = sin botón.">{(p) => <input {...p} className="input" maxLength={60} value={c.cta_label} onChange={(e) => patch({ cta_label: e.target.value })} />}</Field>
        <Field label="Botón final, enlace">{(p) => <input {...p} className="input font-mono text-xs" maxLength={300} value={c.cta_href} onChange={(e) => patch({ cta_href: e.target.value })} />}</Field>
      </div>

      <SaveBar ed={ed} previewPath="/#como-funciona" busy={busy > 0} />
    </div>
  );
}
