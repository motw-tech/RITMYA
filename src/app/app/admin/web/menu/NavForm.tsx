"use client";
import { useState, useTransition } from "react";
import type { NavContent, NavLink } from "@/lib/config";
import { saveNav } from "../_shared/portada-actions";

const SECTIONS = [
  { href: "/#creadores", label: "Home · Presentación (creadores y marcas)" },
  { href: "/#como-funciona", label: "Home · Pasos" },
  { href: "/#historias", label: "Home · Historias" },
  { href: "/#faq", label: "Home · Preguntas frecuentes" },
  { href: "/", label: "Home (arriba)" },
  { href: "/casos", label: "Página Casos" },
  { href: "/precios", label: "Página Precios" },
  { href: "/creadores", label: "Página Creadores" },
  { href: "/artistas", label: "Página Artistas y sellos" },
  { href: "/como-funciona", label: "Página Cómo funciona" },
  { href: "/contacto", label: "Página Contacto" },
];

function Links({ title, help, items, onChange, max }: { title: string; help: string; items: NavLink[]; onChange: (v: NavLink[]) => void; max: number }) {
  const set = (i: number, p: Partial<NavLink>) => onChange(items.map((l, k) => (k === i ? { ...l, ...p } : l)));
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= items.length) return;
    const c = [...items];
    [c[i], c[j]] = [c[j], c[i]];
    onChange(c);
  };
  return (
    <div>
      <p className="label">{title}</p>
      <p className="help mb-3">{help}</p>
      <div className="space-y-2">
        {items.map((l, i) => (
          <div key={i} className="grid gap-2 sm:grid-cols-[1fr_1.4fr_auto]">
            <input className="input" value={l.label} onChange={(e) => set(i, { label: e.target.value })} placeholder="Texto" />
            <div className="flex gap-2">
              <select className="input" value={SECTIONS.some((s) => s.href === l.href) ? l.href : "custom"} onChange={(e) => e.target.value !== "custom" && set(i, { href: e.target.value })}>
                {SECTIONS.map((s) => (
                  <option key={s.href} value={s.href}>{s.label}</option>
                ))}
                <option value="custom">Otro enlace…</option>
              </select>
              <input className="input font-mono text-xs" value={l.href} onChange={(e) => set(i, { href: e.target.value })} placeholder="/ruta o https://" />
            </div>
            <div className="flex items-center gap-1">
              <button type="button" className="btn-ghost px-2 text-xs" onClick={() => move(i, -1)} disabled={i === 0}>↑</button>
              <button type="button" className="btn-ghost px-2 text-xs" onClick={() => move(i, 1)} disabled={i === items.length - 1}>↓</button>
              <button type="button" className="btn-ghost px-2 text-xs text-danger" onClick={() => onChange(items.filter((_, k) => k !== i))}>Quitar</button>
            </div>
          </div>
        ))}
      </div>
      <button type="button" className="btn-secondary mt-3 text-xs" onClick={() => onChange([...items, { label: "", href: "/#creadores" }])} disabled={items.length >= max}>
        + Añadir enlace
      </button>
    </div>
  );
}

export function NavForm({ initial }: { initial: NavContent }) {
  const [c, setC] = useState(initial);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const f = (k: keyof NavContent) => ({ value: String(c[k]), onChange: (e: React.ChangeEvent<HTMLInputElement>) => setC({ ...c, [k]: e.target.value }) });
  return (
    <div className="space-y-8">
      <div className="card space-y-5">
        <p className="font-semibold">Header</p>
        <Links title="Enlaces del menú" help="Cada uno lleva a una sección de la home o a una página. Máximo 7." items={c.header} onChange={(header) => setC({ ...c, header })} max={7} />
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="label">Botón de entrar</label>
            <input className="input" {...f("login_label")} />
          </div>
          <div>
            <label className="label">Botón de registro</label>
            <input className="input" {...f("signup_label")} />
          </div>
        </div>
      </div>
      <div className="card space-y-5">
        <p className="font-semibold">Footer</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className="label">Texto bajo el logo</label>
            <input className="input" {...f("footer_text")} />
          </div>
          <div>
            <label className="label">Email de contacto</label>
            <input className="input" {...f("footer_email")} />
          </div>
          <div>
            <label className="label">Título de la columna de enlaces</label>
            <input className="input" {...f("footer_title")} />
          </div>
          <div className="sm:col-span-2">
            <label className="label">Frase de la línea final</label>
            <input className="input" {...f("footer_claim")} />
          </div>
        </div>
        <Links title="Enlaces del footer" help="La columna de enlaces. La columna Legal es fija. Máximo 10." items={c.footer} onChange={(footer) => setC({ ...c, footer })} max={10} />
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          className="btn-primary"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const r = await saveNav(c);
              setMsg(r.ok ? { ok: true, text: "Guardado. Ya se ve en la web." } : { ok: false, text: r.error ?? "Error" });
            })
          }
        >
          {pending ? "Guardando…" : "Guardar menú"}
        </button>
        {msg && <p className={`text-sm ${msg.ok ? "text-ok" : "text-danger"}`}>{msg.text}</p>}
      </div>
    </div>
  );
}
