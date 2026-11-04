"use client";
import type { ClosingContent } from "@/lib/site-content";
import { Field, SaveBar, useSectionEditor } from "../_shared/editor";

export function ClosingForm({ initial, hasDraft, version }: { initial: ClosingContent; hasDraft: boolean; version: string }) {
  const ed = useSectionEditor("public.closing", initial, { hasDraft, version });
  const c = ed.value;
  const f = (k: keyof ClosingContent) => ({ value: String(c[k]), onChange: (e: React.ChangeEvent<HTMLInputElement>) => ed.set((x) => ({ ...x, [k]: e.target.value })) });
  return (
    <div className="space-y-4">
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={c.enabled} onChange={(e) => ed.set((x) => ({ ...x, enabled: e.target.checked }))} />
        Mostrar la banda de cierre
      </label>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field className="sm:col-span-2" label="Titular">{(p) => <input {...p} className="input" maxLength={100} {...f("title")} />}</Field>
        <Field className="sm:col-span-2" label="Texto">{(p) => <input {...p} className="input" maxLength={200} {...f("text")} />}</Field>
        <Field label="Botón principal, texto">{(p) => <input {...p} className="input" maxLength={60} {...f("primary_label")} />}</Field>
        <Field label="Botón principal, enlace" help="Ruta interna (/registro), https://, mailto: o tel:.">{(p) => <input {...p} className="input font-mono text-xs" maxLength={300} {...f("primary_href")} />}</Field>
        <Field label="Botón secundario, texto" help="Vacío = sin botón.">{(p) => <input {...p} className="input" maxLength={60} {...f("secondary_label")} />}</Field>
        <Field label="Botón secundario, enlace">{(p) => <input {...p} className="input font-mono text-xs" maxLength={300} {...f("secondary_href")} />}</Field>
      </div>
      <SaveBar ed={ed} previewPath="/" />
    </div>
  );
}
