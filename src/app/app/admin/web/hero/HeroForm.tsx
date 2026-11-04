"use client";
import type { HeroContent } from "@/lib/site-content";
import { Field, numText, numValue, SaveBar, useSectionEditor } from "../_shared/editor";

/** Campos controlados: un error al guardar nunca vacía el formulario. */
export function HeroForm({ initial, hasDraft, version }: { initial: HeroContent; hasDraft: boolean; version: string }) {
  const ed = useSectionEditor("public.hero", { ...initial, wordsText: initial.words.join("\n") }, {
    hasDraft,
    version,
    toPayload: ({ wordsText, ...v }) => ({ ...v, words: wordsText.split("\n").map((w) => w.trim()).filter(Boolean) }),
  });
  const c = ed.value;
  const f = (k: keyof typeof c) => ({ value: String(c[k] ?? ""), onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => ed.set((x) => ({ ...x, [k]: e.target.value })) });
  return (
    <div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field className="sm:col-span-2" label="Texto pequeño superior" help="Se sustituye por la píldora de cifras si pones alguna cifra mayor que 0 más abajo.">
          {(p) => <input {...p} className="input" maxLength={120} {...f("eyebrow")} placeholder="Marketplace de creadores para artistas y sellos" />}
        </Field>
        <Field label="Titular, primera línea">{(p) => <input {...p} className="input" maxLength={80} required {...f("title")} />}</Field>
        <Field label="Cada cuánto cambia la frase (ms)" help="2600 = 2,6 s. Da 3 vueltas y se queda fija; se pausa con el ratón encima.">
          {(p) => <input {...p} type="number" min={1000} max={15000} step={100} className="input" value={numText(c.word_interval_ms)} onChange={(e) => ed.set((x) => ({ ...x, word_interval_ms: numValue(e.target.value) }))} />}
        </Field>
        <Field className="sm:col-span-2" label="Segunda línea (en color): una frase por línea; van rotando" help="Máximo 8 frases de 60 caracteres. Si solo pones una, se queda fija sin animación.">
          {(p) => <textarea {...p} className="input min-h-28" {...f("wordsText")} />}
        </Field>
        <Field className="sm:col-span-2" label="Párrafo" help="También es la descripción de la home para buscadores, salvo que pongas otra en Páginas.">
          {(p) => <textarea {...p} className="input min-h-20" maxLength={400} {...f("subtitle")} />}
        </Field>
        <Field label="Botón principal, texto">{(p) => <input {...p} className="input" maxLength={60} required {...f("primary_label")} />}</Field>
        <Field label="Botón principal, enlace" help="Ruta interna (/registro), https://, mailto: o tel:.">
          {(p) => <input {...p} className="input font-mono text-xs" maxLength={300} required {...f("primary_href")} />}
        </Field>
        <Field label="Botón secundario, texto" help="Vacío = no se muestra.">{(p) => <input {...p} className="input" maxLength={60} {...f("secondary_label")} />}</Field>
        <Field label="Botón secundario, enlace">{(p) => <input {...p} className="input font-mono text-xs" maxLength={300} {...f("secondary_href")} />}</Field>
        <Field label="Tiempo entre vídeos del móvil (ms)" help="6500 = 6,5 s. El visitante puede pausar.">
          {(p) => <input {...p} type="number" min={2000} max={30000} step={500} className="input" value={numText(c.phone_interval_ms)} onChange={(e) => ed.set((x) => ({ ...x, phone_interval_ms: numValue(e.target.value) }))} />}
        </Field>
      </div>
      <SaveBar ed={ed} previewPath="/" />
    </div>
  );
}
