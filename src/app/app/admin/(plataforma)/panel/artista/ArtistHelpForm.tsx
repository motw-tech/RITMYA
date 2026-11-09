"use client";
import { useState, useTransition } from "react";
import { saveArtistHelp } from "./actions";

type Faq = { category: string; q: string; a: string };

export function ArtistHelpForm({ initial, defaults, version: initialVersion }: { initial: { intro: string; faq: Faq[] }; defaults: { intro: string; faq: Faq[] }; version: string | null }) {
  const [intro, setIntro] = useState(initial.intro);
  const [version, setVersion] = useState(initialVersion);
  const [faq, setFaq] = useState<Faq[]>(initial.faq);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const set = (i: number, p: Partial<Faq>) => setFaq((xs) => xs.map((x, j) => (j === i ? { ...x, ...p } : x)));
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await saveArtistHelp({ intro, faq }, version);
          if (r.ok && r.version !== undefined) setVersion(r.version);
          setMsg(r.ok ? { ok: true, text: "Guardado. Ya lo ven las organizaciones." } : { ok: false, text: r.error ?? "Error" });
        });
      }}
    >
      <div className="card">
        <label className="label" htmlFor="ah-intro">Entradilla</label>
        <textarea id="ah-intro" className="input min-h-16" maxLength={600} value={intro} onChange={(e) => setIntro(e.target.value)} />
      </div>
      {faq.map((f, i) => (
        <fieldset key={i} className="card grid grid-cols-1 gap-2 sm:grid-cols-[160px_minmax(0,1fr)_auto]">
          <legend className="sr-only">Pregunta {i + 1}</legend>
          <div>
            <label className="label" htmlFor={`ah-c-${i}`}>Categoría</label>
            <input id={`ah-c-${i}`} className="input" maxLength={40} value={f.category} onChange={(e) => set(i, { category: e.target.value })} />
          </div>
          <div>
            <label className="label" htmlFor={`ah-q-${i}`}>Pregunta</label>
            <input id={`ah-q-${i}`} className="input" maxLength={200} value={f.q} onChange={(e) => set(i, { q: e.target.value })} />
            <label className="label mt-2" htmlFor={`ah-a-${i}`}>Respuesta</label>
            <textarea id={`ah-a-${i}`} className="input min-h-20" maxLength={1500} value={f.a} onChange={(e) => set(i, { a: e.target.value })} />
          </div>
          <button type="button" className="btn-ghost self-start text-xs text-danger" onClick={() => setFaq((xs) => xs.filter((_, j) => j !== i))}>Quitar</button>
        </fieldset>
      ))}
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="btn-secondary text-sm" onClick={() => setFaq((xs) => [...xs, { category: xs.at(-1)?.category ?? "Campañas", q: "", a: "" }])}>Añadir pregunta</button>
        <button type="button" className="btn-ghost text-sm" onClick={() => { setIntro(defaults.intro); setFaq(defaults.faq); }}>Restaurar textos por defecto</button>
        <button className="btn-primary" disabled={pending}>{pending ? "Guardando…" : "Guardar"}</button>
        {msg && <p role={msg.ok ? "status" : "alert"} className={`text-sm ${msg.ok ? "text-ok" : "text-danger"}`}>{msg.text}</p>}
      </div>
    </form>
  );
}
