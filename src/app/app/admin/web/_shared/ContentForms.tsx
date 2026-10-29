"use client";
import { useState, useTransition } from "react";
import type { FaqItem, HomeStats, TestimonialItem } from "@/lib/config";
import { saveCases, saveFaq, saveHomeStats, saveTestimonials, type SaveResult } from "./contenido-actions";

type Msg = { ok: boolean; text: string } | null;

function SaveBar({ onSave, pending, msg, label = "Guardar" }: { onSave: () => void; pending: boolean; msg: Msg; label?: string }) {
  return (
    <div className="mt-4 flex flex-wrap items-center gap-3">
      <button type="button" className="btn-primary" onClick={onSave} disabled={pending}>
        {pending ? "Guardando…" : label}
      </button>
      {msg && <p className={`text-sm ${msg.ok ? "text-ok" : "text-danger"}`}>{msg.text}</p>}
    </div>
  );
}

function useSave<T>(fn: (v: T) => Promise<SaveResult>) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<Msg>(null);
  const save = (v: T) =>
    start(async () => {
      const r = await fn(v);
      setMsg(r.ok ? { ok: true, text: "Guardado. Ya se ve en la web." } : { ok: false, text: r.error ?? "Error" });
    });
  return { pending, msg, save };
}

function RowTools({ i, n, onMove, onRemove }: { i: number; n: number; onMove: (d: -1 | 1) => void; onRemove: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
      <button type="button" className="btn-ghost text-xs" onClick={() => onMove(-1)} disabled={i === 0}>↑ Subir</button>
      <button type="button" className="btn-ghost text-xs" onClick={() => onMove(1)} disabled={i === n - 1}>↓ Bajar</button>
      <button type="button" className="btn-ghost text-xs text-danger" onClick={onRemove}>Quitar</button>
      <span className="ml-auto text-xs text-muted">Posición {i + 1}</span>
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
  return { items, update, move, remove, add };
}

/* ---------- Cifras ---------- */
export function StatsForm({ initial }: { initial: HomeStats }) {
  const [v, setV] = useState(initial);
  const { pending, msg, save } = useSave(saveHomeStats);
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
          <div key={k}>
            <label className="label">{label}</label>
            <input type="number" min={0} className="input" value={v[k]} onChange={(e) => setV({ ...v, [k]: Number(e.target.value) })} />
          </div>
        ))}
      </div>
      <SaveBar onSave={() => save(v)} pending={pending} msg={msg} />
    </div>
  );
}

/* ---------- Testimonios ---------- */
export function TestimonialsForm({ initial }: { initial: TestimonialItem[] }) {
  const l = useList<TestimonialItem>(initial.map((t) => ({ ...t, handle: t.handle ?? "" })));
  const { pending, msg, save } = useSave(saveTestimonials);
  return (
    <div>
      {l.items.length === 0 && <p className="text-sm text-muted">No hay testimonios; la sección no se muestra en la home.</p>}
      <div className="space-y-3">
        {l.items.map((t, i) => (
          <div key={i} className="card grid gap-3 p-4 sm:grid-cols-2">
            <div>
              <label className="label">Nombre</label>
              <input className="input" value={t.name} onChange={(e) => l.update(i, { name: e.target.value })} placeholder="Laura García" />
            </div>
            <div>
              <label className="label">Quién es</label>
              <input className="input" value={t.role} onChange={(e) => l.update(i, { role: e.target.value })} placeholder="Creadora · Artista · Sello" />
            </div>
            <div className="sm:col-span-2">
              <label className="label">Frase</label>
              <textarea className="input min-h-20" value={t.quote} onChange={(e) => l.update(i, { quote: e.target.value })} placeholder="Lo que dice de Viralizamos" />
            </div>
            <div>
              <label className="label">Usuario (opcional)</label>
              <input className="input" value={t.handle ?? ""} onChange={(e) => l.update(i, { handle: e.target.value })} placeholder="@usuario" />
            </div>
            <RowTools i={i} n={l.items.length} onMove={(d) => l.move(i, d)} onRemove={() => l.remove(i)} />
          </div>
        ))}
      </div>
      <button type="button" className="btn-secondary mt-3 text-xs" onClick={() => l.add({ name: "", role: "", quote: "", handle: "" })} disabled={l.items.length >= 12}>
        + Añadir testimonio
      </button>
      <SaveBar onSave={() => save(l.items)} pending={pending} msg={msg} label="Guardar testimonios" />
    </div>
  );
}

/* ---------- FAQ ---------- */
export function FaqForm({ initial, defaults }: { initial: FaqItem[]; defaults: FaqItem[] }) {
  const l = useList<FaqItem>(initial.length ? initial : defaults);
  const { pending, msg, save } = useSave(saveFaq);
  return (
    <div>
      <div className="space-y-3">
        {l.items.map((f, i) => (
          <div key={i} className="card grid gap-3 p-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="label">Pregunta</label>
              <input className="input" value={f.q} onChange={(e) => l.update(i, { q: e.target.value })} />
            </div>
            <div className="sm:col-span-2">
              <label className="label">Respuesta</label>
              <textarea className="input min-h-20" value={f.a} onChange={(e) => l.update(i, { a: e.target.value })} />
            </div>
            <RowTools i={i} n={l.items.length} onMove={(d) => l.move(i, d)} onRemove={() => l.remove(i)} />
          </div>
        ))}
      </div>
      <button type="button" className="btn-secondary mt-3 text-xs" onClick={() => l.add({ q: "", a: "" })} disabled={l.items.length >= 20}>
        + Añadir pregunta
      </button>
      <SaveBar onSave={() => save(l.items)} pending={pending} msg={msg} label="Guardar preguntas" />
    </div>
  );
}

/* ---------- Casos de éxito ---------- */
export interface CaseRow {
  artist: string;
  song: string;
  creators: string;
  videos: string;
  views: string;
  cpm_eur: string;
  note: string;
}
export function CasesForm({ initial }: { initial: CaseRow[] }) {
  const l = useList<CaseRow>(initial);
  const { pending, msg, save } = useSave(saveCases);
  return (
    <div>
      {l.items.length === 0 && <p className="text-sm text-muted">Sin casos, la página /casos muestra un texto de “pronto”.</p>}
      <div className="space-y-3">
        {l.items.map((c, i) => (
          <div key={i} className="card grid gap-3 p-4 sm:grid-cols-2">
            <div>
              <label className="label">Artista</label>
              <input className="input" value={c.artist} onChange={(e) => l.update(i, { artist: e.target.value })} />
            </div>
            <div>
              <label className="label">Canción</label>
              <input className="input" value={c.song} onChange={(e) => l.update(i, { song: e.target.value })} />
            </div>
            <div className="grid grid-cols-2 gap-3 sm:col-span-2 sm:grid-cols-4">
              {(
                [
                  ["creators", "Creadores"],
                  ["videos", "Vídeos"],
                  ["views", "Views a 30 días"],
                  ["cpm_eur", "CPM real (€)"],
                ] as const
              ).map(([k, label]) => (
                <div key={k}>
                  <label className="label">{label}</label>
                  <input type="number" min={0} step="any" className="input" value={c[k]} onChange={(e) => l.update(i, { [k]: e.target.value })} />
                </div>
              ))}
            </div>
            <div className="sm:col-span-2">
              <label className="label">Nota (opcional)</label>
              <input className="input" value={c.note} onChange={(e) => l.update(i, { note: e.target.value })} placeholder="Qué pasó en la campaña" />
            </div>
            <RowTools i={i} n={l.items.length} onMove={(d) => l.move(i, d)} onRemove={() => l.remove(i)} />
          </div>
        ))}
      </div>
      <button type="button" className="btn-secondary mt-3 text-xs" onClick={() => l.add({ artist: "", song: "", creators: "", videos: "", views: "", cpm_eur: "", note: "" })} disabled={l.items.length >= 30}>
        + Añadir caso
      </button>
      <SaveBar onSave={() => save(l.items)} pending={pending} msg={msg} label="Guardar casos" />
    </div>
  );
}
