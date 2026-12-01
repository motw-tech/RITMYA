"use client";
import { useState, useTransition } from "react";
import type { PanelContent } from "@/lib/panel-content";
import type { ActionState } from "@/lib/action-state";
import { FormMsg } from "@/components/app/FormMsg";
import { savePanel } from "./actions";

/** Error de una fila o campo («help_faq.2.q») junto a ella (#267). */
function RowError({ errors, prefix }: { errors?: Record<string, string>; prefix: string }) {
  const msgs = Object.entries(errors ?? {}).filter(([k]) => k === prefix || k.startsWith(`${prefix}.`)).map(([, m]) => m);
  return msgs.length ? <p role="alert" className="text-xs text-danger">{[...new Set(msgs)].join(" ")}</p> : null;
}

function Field({ label, help, children }: { label: string; help?: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      {children}
      {help && <span className="help">{help}</span>}
    </label>
  );
}

function RowTools({ i, n, what, onMove, onRemove }: { i: number; n: number; what: string; onMove: (d: -1 | 1) => void; onRemove: () => void }) {
  return (
    <div className="flex items-center gap-1">
      <button type="button" className="btn-ghost px-2 text-xs" onClick={() => onMove(-1)} disabled={i === 0} aria-label={`Subir ${what} ${i + 1}`}>↑</button>
      <button type="button" className="btn-ghost px-2 text-xs" onClick={() => onMove(1)} disabled={i === n - 1} aria-label={`Bajar ${what} ${i + 1}`}>↓</button>
      <button type="button" className="btn-ghost px-2 text-xs text-danger" onClick={onRemove} aria-label={`Quitar ${what} ${i + 1}`}>Quitar</button>
    </div>
  );
}

function useList<T>(initial: T[]) {
  const [items, setItems] = useState<T[]>(initial);
  const update = (i: number, p: Partial<T>) => setItems((xs) => xs.map((x, k) => (k === i ? { ...x, ...p } : x)));
  const move = (i: number, d: -1 | 1) =>
    setItems((xs) => {
      const j = i + d;
      if (j < 0 || j >= xs.length) return xs;
      const c = [...xs];
      [c[i], c[j]] = [c[j], c[i]];
      return c;
    });
  const remove = (i: number) => setItems((xs) => xs.filter((_, k) => k !== i));
  const add = (x: T) => setItems((xs) => [...xs, x]);
  return { items, update, move, remove, add, set: setItems };
}

export function PanelForm({ initial, defaults, version: initialVersion }: { initial: PanelContent; defaults: PanelContent; version: string | null }) {
  const [v, setV] = useState(initial);
  const set = (p: Partial<PanelContent>) => setV((x) => ({ ...x, ...p }));
  // El mínimo se edita como texto y se convierte al guardar: vaciarlo no es 0 € (#167).
  const [payoutMin, setPayoutMin] = useState(String(initial.payout_min_eur ?? ""));
  const rules = useList<{ t: string }>(initial.help_rules.map((t) => ({ t })));
  const faq = useList(initial.help_faq);
  const guides = useList(initial.help_guides);
  const [pending, start] = useTransition();
  const [state, setState] = useState<ActionState>({});
  // Versión leída: si otra persona guarda antes, el servidor rechaza el guardado en vez de pisarlo.
  const [version, setVersion] = useState(initialVersion);
  const errors = state.fieldErrors;

  const save = () =>
    start(async () => {
      const min = payoutMin.trim() === "" ? null : Number(payoutMin.replace(",", "."));
      const r = await savePanel({ ...v, payout_min_eur: min, help_rules: rules.items.map((r) => r.t), help_faq: faq.items, help_guides: guides.items }, version);
      if (r.ok && r.version !== undefined) setVersion(r.version);
      setState(r);
    });

  const saveBar = (
    <div className="mt-4 flex flex-wrap items-center gap-3">
      <button type="button" className="btn-primary" onClick={save} disabled={pending}>{pending ? "Guardando…" : "Guardar todo"}</button>
      <FormMsg state={state} okText="Guardado. Los creadores ya lo ven en su panel." />
    </div>
  );

  return (
    <div className="space-y-6">
      <section className="card">
        <h2 className="mb-3 text-base font-semibold">Sidebar: comunidad y enlaces</h2>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Etiqueta pequeña" help="Ej.: Comunidad"><input className="input" value={v.community_kicker} onChange={(e) => set({ community_kicker: e.target.value })} /></Field>
          <Field label="Texto del bloque" help="Ej.: Grupo de WhatsApp"><input className="input" value={v.community_label} onChange={(e) => set({ community_label: e.target.value })} /></Field>
          <Field label="Enlace" help="Vacío = no se muestra."><input className="input" type="url" value={v.community_url} onChange={(e) => set({ community_url: e.target.value })} placeholder="https://chat.whatsapp.com/…" aria-invalid={errors?.community_url ? true : undefined} /><RowError errors={errors} prefix="community_url" /></Field>
          <Field label="Etiqueta del 2º bloque"><input className="input" value={v.extra_kicker} onChange={(e) => set({ extra_kicker: e.target.value })} /></Field>
          <Field label="Texto del 2º bloque" help="Ej.: Curso gratis, Formación…"><input className="input" value={v.extra_label} onChange={(e) => set({ extra_label: e.target.value })} /></Field>
          <Field label="Enlace del 2º bloque"><input className="input" type="url" value={v.extra_url} onChange={(e) => set({ extra_url: e.target.value })} aria-invalid={errors?.extra_url ? true : undefined} /><RowError errors={errors} prefix="extra_url" /></Field>
          <Field label="Email de soporte"><input className="input" type="email" value={v.support_email} onChange={(e) => set({ support_email: e.target.value })} aria-invalid={errors?.support_email ? true : undefined} /><RowError errors={errors} prefix="support_email" /></Field>
          <Field label="WhatsApp de soporte" help="Con prefijo, solo números. Vacío = sin botón."><input className="input" inputMode="numeric" value={v.support_whatsapp} onChange={(e) => set({ support_whatsapp: e.target.value })} placeholder="34600000000" aria-invalid={errors?.support_whatsapp ? true : undefined} /><RowError errors={errors} prefix="support_whatsapp" /></Field>
          <Field label="Vídeo explicativo del alta" help="Enlace directo a un .mp4 (no YouTube). Sale en «Cómo funciona», al empezar el alta del creador. Vacío = sin vídeo."><input className="input" type="url" value={v.onboarding_video_url ?? ""} onChange={(e) => set({ onboarding_video_url: e.target.value })} placeholder="https://…/como-funciona.mp4" aria-invalid={errors?.onboarding_video_url ? true : undefined} /><RowError errors={errors} prefix="onboarding_video_url" /></Field>
        </div>
        {saveBar}
      </section>

      <section className="card">
        <h2 className="mb-3 text-base font-semibold">Mi cartera y Estadísticas</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Mínimo para pedir cobro (€)" help="En euros enteros, al menos 1 €. Sale en los términos: si lo cambias, se publica una versión nueva y creadores y artistas tendrán que aceptarlos de nuevo."><input type="number" min="1" step="1" className="input" value={payoutMin} onChange={(e) => setPayoutMin(e.target.value)} aria-invalid={errors?.payout_min_eur ? true : undefined} /><RowError errors={errors} prefix="payout_min_eur" /></Field>
          <Field label="Cuándo se piden cobros" help="Ya no se usa: el creador pide el cobro cuando quiere, así que en su panel {payout_days} siempre dice «cuando quieras»."><input className="input" value={v.payout_days} onChange={(e) => set({ payout_days: e.target.value })} /></Field>
          <Field label="Texto junto al botón de pedir cobro"><textarea className="input min-h-20" value={v.payout_note} onChange={(e) => set({ payout_note: e.target.value })} /></Field>
          <Field label="Texto sobre la factura"><textarea className="input min-h-20" value={v.invoice_note} onChange={(e) => set({ invoice_note: e.target.value })} /></Field>
          <div className="sm:col-span-2"><Field label="Instrucciones para grabar las estadísticas"><textarea className="input min-h-24" value={v.stats_instructions} onChange={(e) => set({ stats_instructions: e.target.value })} /></Field></div>
          {[0, 1, 2].map((i) => {
            // Sin huecos: el 2º solo se escribe con el 1º puesto, y el 3º con el 2º.
            const blocked = i > 0 && !(v.ranking_prizes[i - 1] ?? "").trim() && !(v.ranking_prizes[i] ?? "").trim();
            return (
              <Field key={i} label={`Premio ranking trimestral · ${["1º", "2º", "3º"][i]}`} help={i === 0 ? "Vacío = no se muestra el bloque de premios. Se rellenan en orden." : blocked ? `Escribe antes el ${["1º", "2º"][i - 1]}.` : undefined}>
                <input className="input" disabled={blocked} value={v.ranking_prizes[i] ?? ""} onChange={(e) => { const arr = Array.from({ length: 3 }, (_, k) => v.ranking_prizes[k] ?? ""); arr[i] = e.target.value; set({ ranking_prizes: arr }); }} aria-invalid={errors?.ranking_prizes ? true : undefined} />
                {i === 0 && <RowError errors={errors} prefix="ranking_prizes" />}
              </Field>
            );
          })}
        </div>
        {saveBar}
      </section>

      <section className="card">
        <h2 className="mb-1 text-base font-semibold">Ayuda: normas</h2>
        <p className="mb-3 text-xs text-muted">Una por línea. Se muestran en el centro de ayuda.</p>
        <div className="space-y-2">
          {rules.items.map((r, i) => (
            <div key={i}>
              <div className="flex gap-2">
                <input className="input min-w-0" aria-label={`Norma ${i + 1}`} value={r.t} onChange={(e) => rules.update(i, { t: e.target.value })} />
                <RowTools i={i} n={rules.items.length} what="la norma" onMove={(d) => rules.move(i, d)} onRemove={() => rules.remove(i)} />
              </div>
              <RowError errors={errors} prefix={`help_rules.${i}`} />
            </div>
          ))}
        </div>
        <div className="mt-3 flex gap-2">
          <button type="button" className="btn-secondary text-xs" onClick={() => rules.add({ t: "" })}>+ Norma</button>
          <button type="button" className="btn-ghost text-xs" onClick={() => rules.set(defaults.help_rules.map((t) => ({ t })))}>Restaurar las de ejemplo</button>
        </div>
        {saveBar}
      </section>

      <section className="card">
        <h2 className="mb-1 text-base font-semibold">Ayuda: preguntas frecuentes</h2>
        <p className="mb-3 text-xs text-muted">La categoría agrupa las preguntas en pestañas (Cobros, Campañas, Aprobación…).</p>
        <div className="space-y-3">
          {faq.items.map((f, i) => (
            <div key={i} className="grid grid-cols-1 gap-2 rounded-lg border border-border p-3 sm:grid-cols-[140px_minmax(0,1fr)]">
              <input className="input" aria-label={`Categoría de la pregunta ${i + 1}`} value={f.category} onChange={(e) => faq.update(i, { category: e.target.value })} placeholder="Categoría" />
              <input className="input" aria-label={`Pregunta ${i + 1}`} value={f.q} onChange={(e) => faq.update(i, { q: e.target.value })} placeholder="Pregunta" />
              <textarea className="input min-h-16 sm:col-span-2" aria-label={`Respuesta ${i + 1}`} value={f.a} onChange={(e) => faq.update(i, { a: e.target.value })} placeholder="Respuesta" />
              <div className="sm:col-span-2"><RowError errors={errors} prefix={`help_faq.${i}`} /><RowTools i={i} n={faq.items.length} what="la pregunta" onMove={(d) => faq.move(i, d)} onRemove={() => faq.remove(i)} /></div>
            </div>
          ))}
        </div>
        <div className="mt-3 flex gap-2">
          <button type="button" className="btn-secondary text-xs" onClick={() => faq.add({ category: faq.items.at(-1)?.category ?? "Cobros", q: "", a: "" })}>+ Pregunta</button>
          <button type="button" className="btn-ghost text-xs" onClick={() => faq.set(defaults.help_faq)}>Restaurar las de ejemplo</button>
        </div>
        {saveBar}
      </section>

      <section className="card">
        <h2 className="mb-1 text-base font-semibold">Ayuda: guías</h2>
        <p className="mb-3 text-xs text-muted">Se agrupan por sección. Si pones un enlace, abre esa página; si no, muestra el texto en el propio panel.</p>
        <div className="space-y-3">
          {guides.items.map((g, i) => (
            <div key={i} className="grid grid-cols-1 gap-2 rounded-lg border border-border p-3 sm:grid-cols-[140px_minmax(0,1fr)_minmax(0,1fr)]">
              <input className="input" aria-label={`Sección de la guía ${i + 1}`} value={g.section} onChange={(e) => guides.update(i, { section: e.target.value })} placeholder="Sección" />
              <input className="input" aria-label={`Título de la guía ${i + 1}`} value={g.title} onChange={(e) => guides.update(i, { title: e.target.value })} placeholder="Título" />
              <input className="input" type="url" aria-label={`Enlace de la guía ${i + 1} (opcional)`} value={g.href ?? ""} onChange={(e) => guides.update(i, { href: e.target.value })} placeholder="Enlace (opcional)" />
              <textarea className="input min-h-16 sm:col-span-3" aria-label={`Texto de la guía ${i + 1}`} value={g.text} onChange={(e) => guides.update(i, { text: e.target.value })} placeholder="Texto de la guía" />
              <div className="sm:col-span-3"><RowError errors={errors} prefix={`help_guides.${i}`} /><RowTools i={i} n={guides.items.length} what="la guía" onMove={(d) => guides.move(i, d)} onRemove={() => guides.remove(i)} /></div>
            </div>
          ))}
        </div>
        <div className="mt-3 flex gap-2">
          <button type="button" className="btn-secondary text-xs" onClick={() => guides.add({ section: guides.items.at(-1)?.section ?? "Primeros pasos", title: "", text: "" })}>+ Guía</button>
          <button type="button" className="btn-ghost text-xs" onClick={() => guides.set(defaults.help_guides)}>Restaurar las de ejemplo</button>
        </div>
        {saveBar}
      </section>
    </div>
  );
}
