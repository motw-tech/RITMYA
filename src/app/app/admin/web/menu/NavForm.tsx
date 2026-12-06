"use client";
import { useRef } from "react";
import type { NavContent, NavLink } from "@/lib/site-content";
import { Field, moveItem, SaveBar, useSectionEditor } from "../_shared/editor";

const DESTINATIONS = [
  { href: "/", label: "Home (arriba)" },
  { href: "/#como-funciona", label: "Home · Pasos" },
  { href: "/#historias", label: "Home · Historias" },
  { href: "/#faq", label: "Home · Preguntas frecuentes" },
  { href: "/#invita", label: "Home · Invita y gana" },
  { href: "/#retira", label: "Home · Retira tu dinero" },
  { href: "/creadores", label: "Página Para influencers (cuánto cobras)" },
  { href: "/artistas", label: "Página Para artistas y sellos" },
  { href: "/como-funciona", label: "Página Cómo funciona" },
  { href: "/precios", label: "Página Precios" },
  { href: "/casos", label: "Página Casos" },
  { href: "/contacto", label: "Página Contacto" },
];

function Links({ title, help, items, onChange, max, unavailable }: { title: string; help: string; items: NavLink[]; onChange: (v: NavLink[]) => void; max: number; unavailable: string[] }) {
  const urlInputs = useRef<(HTMLInputElement | null)[]>([]);
  const set = (i: number, p: Partial<NavLink>) => onChange(items.map((l, k) => (k === i ? { ...l, ...p } : l)));
  const off = new Set(unavailable);
  return (
    <fieldset>
      <legend className="label">{title}</legend>
      <p className="help mb-3">{help}</p>
      <div className="space-y-2">
        {items.map((l, i) => {
          const known = DESTINATIONS.some((s) => s.href === l.href);
          return (
            <div key={i}>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_auto]">
                <input className="input" value={l.label} maxLength={40} onChange={(e) => set(i, { label: e.target.value })} placeholder="Texto" aria-label={`${title}: texto del enlace ${i + 1}`} />
                <div className="flex flex-col gap-2 sm:flex-row">
                  <select
                    className="input min-w-0"
                    value={known ? l.href : "custom"}
                    aria-label={`${title}: destino del enlace ${i + 1}`}
                    onChange={(e) => {
                      if (e.target.value === "custom") {
                        // "Otro enlace…": vacía el destino y lleva el foco al campo para escribirlo.
                        set(i, { href: "" });
                        setTimeout(() => urlInputs.current[i]?.focus(), 0);
                      } else set(i, { href: e.target.value });
                    }}
                  >
                    {DESTINATIONS.map((s) => (
                      <option key={s.href} value={s.href}>
                        {s.label}
                        {off.has(s.href) ? " (ahora no visible)" : ""}
                      </option>
                    ))}
                    <option value="custom">Otro enlace…</option>
                  </select>
                  <input
                    ref={(el) => {
                      urlInputs.current[i] = el;
                    }}
                    className="input min-w-0 font-mono text-xs"
                    value={l.href}
                    maxLength={300}
                    onChange={(e) => set(i, { href: e.target.value })}
                    placeholder="/ruta o https://"
                    aria-label={`${title}: dirección del enlace ${i + 1}`}
                  />
                </div>
                <div className="flex items-center gap-1">
                  <button type="button" className="btn-ghost px-2 text-xs" onClick={() => onChange(moveItem(items, i, -1))} disabled={i === 0} aria-label={`Subir enlace ${i + 1}`}>↑</button>
                  <button type="button" className="btn-ghost px-2 text-xs" onClick={() => onChange(moveItem(items, i, 1))} disabled={i === items.length - 1} aria-label={`Bajar enlace ${i + 1}`}>↓</button>
                  <button type="button" className="btn-ghost px-2 text-xs text-danger" onClick={() => onChange(items.filter((_, k) => k !== i))} aria-label={`Quitar enlace ${i + 1}`}>Quitar</button>
                </div>
              </div>
              {off.has(l.href) && <p className="help text-warn">Esta sección está oculta o vacía: el enlace no se muestra en la web hasta que tenga contenido.</p>}
            </div>
          );
        })}
      </div>
      <button type="button" className="btn-secondary mt-3 text-xs" onClick={() => onChange([...items, { label: "", href: "/" }])} disabled={items.length >= max}>
        + Añadir enlace
      </button>
    </fieldset>
  );
}

export function NavForm({ initial, hasDraft, version, unavailable }: { initial: NavContent; hasDraft: boolean; version: string; unavailable: string[] }) {
  const ed = useSectionEditor("public.nav", initial, { hasDraft, version });
  const c = ed.value;
  const f = (k: keyof NavContent) => ({ value: String(c[k] ?? ""), onChange: (e: React.ChangeEvent<HTMLInputElement>) => ed.set((x) => ({ ...x, [k]: e.target.value })) });
  return (
    <div className="space-y-8">
      <div className="card space-y-5">
        <p className="font-semibold">Header</p>
        <Links title="Enlaces del menú" help="Cada uno lleva a una sección de la home o a una página. Máximo 7." items={c.header} onChange={(header) => ed.set((x) => ({ ...x, header }))} max={7} unavailable={unavailable} />
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Botón de entrar">{(p) => <input {...p} className="input" maxLength={30} {...f("login_label")} />}</Field>
          <Field label="Botón de registro" help="El botón principal del menú sin sesión (con sesión sale «Ir a mi panel»).">{(p) => <input {...p} className="input" maxLength={30} {...f("signup_label")} />}</Field>
        </div>
      </div>
      <div className="card space-y-5">
        <p className="font-semibold">Footer y contacto</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field className="sm:col-span-2" label="Texto bajo el logo">{(p) => <input {...p} className="input" maxLength={200} {...f("footer_text")} />}</Field>
          <Field label="Email de contacto" help="Se usa en el footer, en /contacto, en los mensajes de error y en los textos legales.">{(p) => <input {...p} type="email" className="input" maxLength={80} {...f("footer_email")} />}</Field>
          <Field label="Título de la columna de enlaces">{(p) => <input {...p} className="input" maxLength={40} {...f("footer_title")} />}</Field>
          <Field label="Teléfono (opcional)" help="Se muestra en /contacto.">{(p) => <input {...p} type="tel" className="input" maxLength={20} {...f("contact_phone")} placeholder="+34 600 000 000" />}</Field>
          <Field label="Enlace para reservar una llamada (opcional)" help="Calendly, Google Calendar… (https://). Se muestra en /contacto.">{(p) => <input {...p} type="url" className="input" maxLength={300} {...f("booking_url")} placeholder="https://" />}</Field>
          <Field label="App Store (opcional)" help="Enlace de la app en la App Store (https://). Sale en el pie.">{(p) => <input {...p} type="url" className="input" maxLength={300} {...f("app_store_url")} placeholder="https://apps.apple.com/…" />}</Field>
          <Field label="Google Play (opcional)" help="Enlace de la app en Google Play (https://). Sale en el pie.">{(p) => <input {...p} type="url" className="input" maxLength={300} {...f("google_play_url")} placeholder="https://play.google.com/…" />}</Field>
          <Field label="Instagram de Ritmya (opcional)" help="Sale en el pie y en los datos para buscadores (sameAs).">{(p) => <input {...p} type="url" className="input" maxLength={300} {...f("instagram_url")} placeholder="https://www.instagram.com/…" />}</Field>
          <Field label="TikTok de Ritmya (opcional)" help="Sale en el pie y en los datos para buscadores (sameAs).">{(p) => <input {...p} type="url" className="input" maxLength={300} {...f("tiktok_url")} placeholder="https://www.tiktok.com/@…" />}</Field>
          <Field className="sm:col-span-2" label="Frase de la línea final">{(p) => <input {...p} className="input" maxLength={120} {...f("footer_claim")} />}</Field>
        </div>
        <Links
          title="Enlaces del footer"
          help="La columna de enlaces (máximo 10). La columna Legal es fija. Si no enlazas Para creadores, Para artistas, Cómo funciona o Precios, aparecen solos en una columna “Plataforma”."
          items={c.footer}
          onChange={(footer) => ed.set((x) => ({ ...x, footer }))}
          max={10}
          unavailable={unavailable}
        />
      </div>
      <SaveBar ed={ed} previewPath="/" />
    </div>
  );
}
