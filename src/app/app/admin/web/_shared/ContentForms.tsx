"use client";
import type { CaseItem, FaqContent, HomeStats, TestimonialsContent } from "@/lib/site-content";
import { Field, moveItem, NavLinksWarning, numText, numValue, RowTools, SaveBar, useSectionEditor } from "./editor";

/* ---------- Cifras de la píldora del hero ---------- */
export function StatsForm({ initial, hasDraft, version }: { initial: HomeStats; hasDraft: boolean; version: string }) {
  const ed = useSectionEditor("public.home_stats", initial, { hasDraft, version });
  return (
    <div>
      <div className="grid gap-3 sm:grid-cols-3">
        {(
          [
            ["creators", "Creadores registrados"],
            ["videos", "Vídeos publicados"],
            ["views", "Views conseguidas"],
          ] as const
        ).map(([k, label]) => (
          <Field key={k} label={label}>
            {(p) => <input {...p} type="number" min={0} step={1} className="input" value={numText(ed.value[k])} onChange={(e) => ed.set((v) => ({ ...v, [k]: numValue(e.target.value) }))} />}
          </Field>
        ))}
      </div>
      <SaveBar ed={ed} previewPath="/" />
    </div>
  );
}

/* ---------- Testimonios ---------- */
export function TestimonialsForm({ initial, hasDraft, version }: { initial: TestimonialsContent; hasDraft: boolean; version: string }) {
  const ed = useSectionEditor("public.testimonials", { ...initial, items: initial.items.map((t) => ({ ...t, handle: t.handle ?? "" })) }, { hasDraft, version });
  const c = ed.value;
  const upd = (i: number, p: Partial<(typeof c.items)[number]>) => ed.set((v) => ({ ...v, items: v.items.map((x, k) => (k === i ? { ...x, ...p } : x)) }));
  return (
    <div className="space-y-5">
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={c.enabled} onChange={(e) => ed.set((v) => ({ ...v, enabled: e.target.checked }))} />
        Mostrar esta sección en la home
      </label>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Texto pequeño" help="Para no confundirla con Historias (resultados de campañas).">
          {(p) => <input {...p} className="input" maxLength={60} value={c.eyebrow} onChange={(e) => ed.set((v) => ({ ...v, eyebrow: e.target.value }))} />}
        </Field>
        <Field label="Titular">{(p) => <input {...p} className="input" maxLength={120} value={c.title} onChange={(e) => ed.set((v) => ({ ...v, title: e.target.value }))} />}</Field>
      </div>
      {c.items.length === 0 && <p className="text-sm text-muted">No hay testimonios; la sección no se muestra en la home.</p>}
      <div className="space-y-3">
        {c.items.map((t, i) => (
          <fieldset key={i} className="card grid gap-3 p-4 sm:grid-cols-2">
            <legend className="sr-only">Testimonio {i + 1}</legend>
            <Field label="Nombre">{(p) => <input {...p} className="input" maxLength={60} value={t.name} onChange={(e) => upd(i, { name: e.target.value })} placeholder="Laura García" />}</Field>
            <Field label="Quién es">{(p) => <input {...p} className="input" maxLength={40} value={t.role} onChange={(e) => upd(i, { role: e.target.value })} placeholder="Creadora · Artista · Sello" />}</Field>
            <Field className="sm:col-span-2" label="Frase">{(p) => <textarea {...p} className="input min-h-20" maxLength={400} value={t.quote} onChange={(e) => upd(i, { quote: e.target.value })} placeholder="Lo que dice de Ritmya" />}</Field>
            <Field label="Usuario (opcional)">{(p) => <input {...p} className="input" maxLength={60} value={t.handle ?? ""} onChange={(e) => upd(i, { handle: e.target.value })} placeholder="@usuario" />}</Field>
            <RowTools i={i} n={c.items.length} onMove={(d) => ed.set((v) => ({ ...v, items: moveItem(v.items, i, d) }))} onRemove={() => ed.set((v) => ({ ...v, items: v.items.filter((_, k) => k !== i) }))} />
          </fieldset>
        ))}
      </div>
      <button type="button" className="btn-secondary text-xs" onClick={() => ed.set((v) => ({ ...v, items: [...v.items, { name: "", role: "", quote: "", handle: "" }] }))} disabled={c.items.length >= 12}>
        + Añadir testimonio
      </button>
      <SaveBar ed={ed} previewPath="/" />
    </div>
  );
}

/* ---------- FAQ ---------- */
export function FaqForm({ initial, hasDraft, version, navLinks }: { initial: FaqContent; hasDraft: boolean; version: string; navLinks: number }) {
  const ed = useSectionEditor("public.faq", initial, { hasDraft, version });
  const c = ed.value;
  const upd = (i: number, p: Partial<(typeof c.items)[number]>) => ed.set((v) => ({ ...v, items: v.items.map((x, k) => (k === i ? { ...x, ...p } : x)) }));
  return (
    <div className="space-y-5">
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={c.enabled} onChange={(e) => ed.set((v) => ({ ...v, enabled: e.target.checked }))} />
        Mostrar esta sección en la home
      </label>
      <NavLinksWarning count={navLinks} hidden={!c.enabled || c.items.length === 0} />
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Texto pequeño">{(p) => <input {...p} className="input" maxLength={60} value={c.eyebrow} onChange={(e) => ed.set((v) => ({ ...v, eyebrow: e.target.value }))} />}</Field>
        <Field label="Titular, primera línea">{(p) => <input {...p} className="input" maxLength={60} value={c.title} onChange={(e) => ed.set((v) => ({ ...v, title: e.target.value }))} />}</Field>
        <Field label="Titular, segunda línea (en color)">{(p) => <input {...p} className="input" maxLength={60} value={c.highlight} onChange={(e) => ed.set((v) => ({ ...v, highlight: e.target.value }))} />}</Field>
      </div>
      <p className="help">
        En las respuestas puedes escribir <code>{"{comision_retirada}"}</code> o <code>{"{comision_servicio}"}</code> y se mostrará el porcentaje actual de Parámetros, y <code>{"{minimo_seguidores}"}</code> o <code>{"{minimo_views}"}</code> para el mínimo para entrar como creador (TikTok), y <code>{"{comision_creador}"}</code> o <code>{"{cobro_100}"}</code> (lo que cobra el creador de cada 100 €), y <code>{"{cobro_anticipado_minimo}"}</code> o <code>{"{comision_banco}"}</code> (mínimo del cobro anticipado y € por cobro a un banco que no es Revolut). Con la lista vacía la sección no se muestra.
      </p>
      <div className="space-y-3">
        {c.items.map((f, i) => (
          <fieldset key={i} className="card grid gap-3 p-4 sm:grid-cols-2">
            <legend className="sr-only">Pregunta {i + 1}</legend>
            <Field className="sm:col-span-2" label="Pregunta">{(p) => <input {...p} className="input" maxLength={160} value={f.q} onChange={(e) => upd(i, { q: e.target.value })} />}</Field>
            <Field className="sm:col-span-2" label="Respuesta">{(p) => <textarea {...p} className="input min-h-20" maxLength={800} value={f.a} onChange={(e) => upd(i, { a: e.target.value })} />}</Field>
            <RowTools i={i} n={c.items.length} onMove={(d) => ed.set((v) => ({ ...v, items: moveItem(v.items, i, d) }))} onRemove={() => ed.set((v) => ({ ...v, items: v.items.filter((_, k) => k !== i) }))} />
          </fieldset>
        ))}
      </div>
      <button type="button" className="btn-secondary text-xs" onClick={() => ed.set((v) => ({ ...v, items: [...v.items, { q: "", a: "" }] }))} disabled={c.items.length >= 20}>
        + Añadir pregunta
      </button>
      <SaveBar ed={ed} previewPath="/#faq" />
    </div>
  );
}

/* ---------- Casos de éxito ---------- */
type CaseRow = Omit<CaseItem, "song" | "note"> & { song: string; note: string };

export function CasesForm({ initial, hasDraft, version }: { initial: CaseItem[]; hasDraft: boolean; version: string }) {
  const ed = useSectionEditor<CaseRow[]>("public.cases", initial.map((c) => ({ ...c, song: c.song ?? "", note: c.note ?? "" })), {
    hasDraft,
    version,
    // Las cifras vacías se guardan como "sin dato" (no como 0).
    toPayload: (rows) => rows.map((r) => Object.fromEntries(Object.entries(r).filter(([, v]) => !(typeof v === "number" && Number.isNaN(v))))),
  });
  const rows = ed.value;
  const upd = (i: number, p: Partial<CaseRow>) => ed.set((xs) => xs.map((x, k) => (k === i ? { ...x, ...p } : x)));
  return (
    <div>
      {rows.length === 0 && <p className="text-sm text-muted">Sin casos, /casos muestra el bloque “Sobre nosotros”, no se indexa y no aparece en el menú ni en el footer.</p>}
      <div className="space-y-3">
        {rows.map((c, i) => (
          <fieldset key={i} className="card grid gap-3 p-4 sm:grid-cols-2">
            <legend className="sr-only">Caso {i + 1}</legend>
            <Field label="Artista">{(p) => <input {...p} className="input" maxLength={80} value={c.artist} onChange={(e) => upd(i, { artist: e.target.value })} />}</Field>
            <Field label="Canción">{(p) => <input {...p} className="input" maxLength={120} value={c.song} onChange={(e) => upd(i, { song: e.target.value })} />}</Field>
            <div className="grid grid-cols-2 gap-3 sm:col-span-2 sm:grid-cols-4">
              {(
                [
                  ["creators", "Creadores", 1],
                  ["videos", "Vídeos", 1],
                  ["views", "Views a 30 días", 1],
                  ["cpm_eur", "CPM real (€)", 0.01],
                ] as const
              ).map(([k, label, step]) => (
                <Field key={k} label={label}>
                  {(p) => <input {...p} type="number" min={0} step={step} className="input" value={numText(c[k] ?? Number.NaN)} onChange={(e) => upd(i, { [k]: numValue(e.target.value) })} />}
                </Field>
              ))}
            </div>
            <Field className="sm:col-span-2" label="Nota (opcional)">{(p) => <input {...p} className="input" maxLength={300} value={c.note} onChange={(e) => upd(i, { note: e.target.value })} placeholder="Qué pasó en la campaña" />}</Field>
            <RowTools i={i} n={rows.length} onMove={(d) => ed.set((xs) => moveItem(xs, i, d))} onRemove={() => ed.set((xs) => xs.filter((_, k) => k !== i))} />
          </fieldset>
        ))}
      </div>
      <button type="button" className="btn-secondary mt-3 text-xs" onClick={() => ed.set((xs) => [...xs, { artist: "", song: "", note: "" }])} disabled={rows.length >= 30}>
        + Añadir caso
      </button>
      <SaveBar ed={ed} previewPath="/casos" />
    </div>
  );
}
