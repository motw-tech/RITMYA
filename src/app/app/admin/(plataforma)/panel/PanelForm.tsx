"use client";
import { useState, useTransition } from "react";
import type { PanelContent } from "@/lib/panel-content";
import { savePanel } from "./actions";

function Field({ label, help, children }: { label: string; help?: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      {children}
      {help && <span className="help">{help}</span>}
    </label>
  );
}

function RowTools({ i, n, onMove, onRemove }: { i: number; n: number; onMove: (d: -1 | 1) => void; onRemove: () => void }) {
  return (
    <div className="flex items-center gap-1">
      <button type="button" className="btn-ghost px-2 text-xs" onClick={() => onMove(-1)} disabled={i === 0}>↑</button>
      <button type="button" className="btn-ghost px-2 text-xs" onClick={() => onMove(1)} disabled={i === n - 1}>↓</button>
      <button type="button" className="btn-ghost px-2 text-xs text-danger" onClick={onRemove}>Quitar</button>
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

export function PanelForm({ initial, defaults }: { initial: PanelContent; defaults: PanelContent }) {
  const [v, setV] = useState(initial);
  const set = (p: Partial<PanelContent>) => setV((x) => ({ ...x, ...p }));
  const rules = useList<{ t: string }>(initial.help_rules.map((t) => ({ t })));
  const faq = useList(initial.help_faq);
  const guides = useList(initial.help_guides);
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const save = () =>
    start(async () => {
      const r = await savePanel({ ...v, help_rules: rules.items.map((r) => r.t), help_faq: faq.items, help_guides: guides.items });
      setMsg(r.ok ? { ok: true, text: "Guardado. Los creadores ya lo ven en su panel." } : { ok: false, text: r.error ?? "Error" });
    });

  const saveBar = (
    <div className="mt-4 flex flex-wrap items-center gap-3">
      <button type="button" className="btn-primary" onClick={save} disabled={pending}>{pending ? "Guardando…" : "Guardar todo"}</button>
      {msg && <p className={`text-sm ${msg.ok ? "text-ok" : "text-danger"}`}>{msg.text}</p>}
    </div>
  );

  return (
    <div className="space-y-6">
      <section className="card">
        <h2 className="mb-3 text-base font-semibold">Sidebar: comunidad y enlaces</h2>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Etiqueta pequeña" help="Ej.: Comunidad"><input className="input" value={v.community_kicker} onChange={(e) => set({ community_kicker: e.target.value })} /></Field>
          <Field label="Texto del bloque" help="Ej.: Grupo de WhatsApp"><input className="input" value={v.community_label} onChange={(e) => set({ community_label: e.target.value })} /></Field>
          <Field label="Enlace" help="Vacío = no se muestra."><input className="input" value={v.community_url} onChange={(e) => set({ community_url: e.target.value })} placeholder="https://chat.whatsapp.com/…" /></Field>
          <Field label="Etiqueta del 2º bloque"><input className="input" value={v.extra_kicker} onChange={(e) => set({ extra_kicker: e.target.value })} /></Field>
          <Field label="Texto del 2º bloque" help="Ej.: Curso gratis, Formación…"><input className="input" value={v.extra_label} onChange={(e) => set({ extra_label: e.target.value })} /></Field>
          <Field label="Enlace del 2º bloque"><input className="input" value={v.extra_url} onChange={(e) => set({ extra_url: e.target.value })} /></Field>
          <Field label="Email de soporte"><input className="input" value={v.support_email} onChange={(e) => set({ support_email: e.target.value })} /></Field>
          <Field label="WhatsApp de soporte" help="Con prefijo, solo números. Vacío = sin botón."><input className="input" value={v.support_whatsapp} onChange={(e) => set({ support_whatsapp: e.target.value })} placeholder="34600000000" /></Field>
        </div>
        {saveBar}
      </section>

      <section className="card">
        <h2 className="mb-3 text-base font-semibold">Mi dinero y Estadísticas</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Mínimo para pedir cobro (€)"><input type="number" className="input" value={v.payout_min_eur} onChange={(e) => set({ payout_min_eur: Number(e.target.value) })} /></Field>
          <Field label="Cuándo se piden cobros" help="Se inserta en frases: «Pedimos cobros …»"><input className="input" value={v.payout_days} onChange={(e) => set({ payout_days: e.target.value })} /></Field>
          <Field label="Texto junto al botón de pedir cobro"><textarea className="input min-h-20" value={v.payout_note} onChange={(e) => set({ payout_note: e.target.value })} /></Field>
          <Field label="Texto sobre la factura"><textarea className="input min-h-20" value={v.invoice_note} onChange={(e) => set({ invoice_note: e.target.value })} /></Field>
          <div className="sm:col-span-2"><Field label="Instrucciones para grabar las estadísticas"><textarea className="input min-h-24" value={v.stats_instructions} onChange={(e) => set({ stats_instructions: e.target.value })} /></Field></div>
          {[0, 1, 2].map((i) => (
            <Field key={i} label={`Premio ranking trimestral · ${["1º", "2º", "3º"][i]}`} help={i === 0 ? "Vacío = no se muestra el bloque de premios." : undefined}>
              <input className="input" value={v.ranking_prizes[i] ?? ""} onChange={(e) => { const arr = [...v.ranking_prizes]; arr[i] = e.target.value; set({ ranking_prizes: arr }); }} />
            </Field>
          ))}
        </div>
        {saveBar}
      </section>

      <section className="card">
        <h2 className="mb-1 text-base font-semibold">Ayuda: normas</h2>
        <p className="mb-3 text-xs text-muted">Una por línea. Se muestran en el centro de ayuda.</p>
        <div className="space-y-2">
          {rules.items.map((r, i) => (
            <div key={i} className="flex gap-2">
              <input className="input" value={r.t} onChange={(e) => rules.update(i, { t: e.target.value })} />
              <RowTools i={i} n={rules.items.length} onMove={(d) => rules.move(i, d)} onRemove={() => rules.remove(i)} />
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
            <div key={i} className="grid gap-2 rounded-lg border border-border p-3 sm:grid-cols-[140px_1fr]">
              <input className="input" value={f.category} onChange={(e) => faq.update(i, { category: e.target.value })} placeholder="Categoría" />
              <input className="input" value={f.q} onChange={(e) => faq.update(i, { q: e.target.value })} placeholder="Pregunta" />
              <textarea className="input min-h-16 sm:col-span-2" value={f.a} onChange={(e) => faq.update(i, { a: e.target.value })} placeholder="Respuesta" />
              <div className="sm:col-span-2"><RowTools i={i} n={faq.items.length} onMove={(d) => faq.move(i, d)} onRemove={() => faq.remove(i)} /></div>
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
            <div key={i} className="grid gap-2 rounded-lg border border-border p-3 sm:grid-cols-[140px_1fr_1fr]">
              <input className="input" value={g.section} onChange={(e) => guides.update(i, { section: e.target.value })} placeholder="Sección" />
              <input className="input" value={g.title} onChange={(e) => guides.update(i, { title: e.target.value })} placeholder="Título" />
              <input className="input" value={g.href ?? ""} onChange={(e) => guides.update(i, { href: e.target.value })} placeholder="Enlace (opcional)" />
              <textarea className="input min-h-16 sm:col-span-3" value={g.text} onChange={(e) => guides.update(i, { text: e.target.value })} placeholder="Texto de la guía" />
              <div className="sm:col-span-3"><RowTools i={i} n={guides.items.length} onMove={(d) => guides.move(i, d)} onRemove={() => guides.remove(i)} /></div>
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
