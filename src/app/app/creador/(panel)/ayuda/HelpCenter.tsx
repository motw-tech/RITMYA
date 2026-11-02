"use client";
import { useMemo, useState, useTransition } from "react";
import { Icon } from "@/components/app/icons";
import type { HelpFaq, HelpGuide } from "@/lib/panel-content";
import { sendHelpMessage } from "../actions";

const QUICK = ["cobro", "factura", "verificar cuenta", "vídeo rechazado", "bonus", "referidos", "precio"];

export function HelpCenter({ faq, guides, rules, supportEmail, whatsapp }: { faq: HelpFaq[]; guides: HelpGuide[]; rules: string[]; supportEmail: string; whatsapp: string }) {
  const [q, setQ] = useState("");
  const categories = useMemo(() => [...new Set(faq.map((f) => f.category))], [faq]);
  const [cat, setCat] = useState<string>(categories[0] ?? "");
  const term = q.trim().toLowerCase();
  const list = term ? faq.filter((f) => (f.q + " " + f.a + " " + f.category).toLowerCase().includes(term)) : faq.filter((f) => f.category === cat);
  const guideSections = useMemo(() => [...new Set(guides.map((g) => g.section))], [guides]);
  const [openGuide, setOpenGuide] = useState<HelpGuide | null>(null);

  return (
    <div className="space-y-8">
      {/* Buscador */}
      <div>
        <label className="relative block">
          <Icon name="search" size={18} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-white/40" />
          <input className="input !rounded-full !py-3 !pl-11 text-base" placeholder="Busca: cobro, verificar cuenta, vídeo rechazado…" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {QUICK.map((t) => (
            <button key={t} className="rounded-full border border-white/10 px-2.5 py-1 text-[11px] text-white/60 hover:border-brand hover:text-white" onClick={() => setQ(t)}>{t}</button>
          ))}
        </div>
      </div>

      {/* FAQ */}
      <section>
        <h2 className="mb-3 flex items-center gap-2 text-sm font-bold uppercase tracking-wide"><Icon name="help" size={16} className="text-brand" /> Preguntas frecuentes</h2>
        {!term && (
          <div className="mb-4 flex flex-wrap gap-2">
            {categories.map((c) => (
              <button key={c} className="vz-chip" data-on={c === cat} onClick={() => setCat(c)}>
                {c} <span className="text-white/40">{faq.filter((f) => f.category === c).length}</span>
              </button>
            ))}
          </div>
        )}
        {list.length ? (
          <div className="divide-y divide-white/10 rounded-2xl border border-white/10 bg-surface">
            {list.map((f) => (
              <details key={f.q} className="group px-5">
                <summary className="flex items-center justify-between gap-4 py-4 text-sm font-semibold">
                  <span>{f.q}</span>
                  <Icon name="chevron" size={16} className="vz-acc-icon shrink-0 text-white/40 transition" />
                </summary>
                <div className="pb-4 text-sm leading-relaxed text-white/65">{f.a}</div>
              </details>
            ))}
          </div>
        ) : (
          <p className="rounded-2xl border border-dashed border-white/15 px-5 py-8 text-center text-sm text-white/50">Nada con “{q}”. Prueba con otra palabra o escríbenos abajo.</p>
        )}
      </section>

      {/* Guías */}
      <section>
        <h2 className="mb-3 flex items-center gap-2 text-sm font-bold uppercase tracking-wide"><Icon name="videos" size={16} className="text-brand" /> Guías</h2>
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {guideSections.map((sec) => (
            <div key={sec} className="rounded-2xl border border-white/10 bg-surface p-4">
              <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-white/40">{sec}</p>
              <ul className="divide-y divide-white/10">
                {guides.filter((g) => g.section === sec).map((g) => (
                  <li key={g.title}>
                    {g.href ? (
                      <a href={g.href} className="flex items-center justify-between gap-2 py-2 text-sm hover:text-brand"><span>{g.title}</span><Icon name="arrow" size={14} className="text-white/30" /></a>
                    ) : (
                      <button className="flex w-full items-center justify-between gap-2 py-2 text-left text-sm hover:text-brand" onClick={() => setOpenGuide(g)}><span>{g.title}</span><Icon name="arrow" size={14} className="text-white/30" /></button>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        {openGuide && (
          <div className="mt-4 rounded-2xl border border-brand/30 bg-brand/5 p-5 text-sm">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-brand">{openGuide.section}</p>
                <p className="mt-1 text-base font-bold">{openGuide.title}</p>
              </div>
              <button className="text-white/40 hover:text-white" onClick={() => setOpenGuide(null)} aria-label="Cerrar"><Icon name="close" size={18} /></button>
            </div>
            <p className="mt-3 leading-relaxed text-white/70">{openGuide.text}</p>
          </div>
        )}
      </section>

      {/* Normas */}
      <section>
        <h2 className="mb-3 flex items-center gap-2 text-sm font-bold uppercase tracking-wide"><Icon name="shield" size={16} className="text-brand" /> Normas</h2>
        <ul className="grid gap-2 sm:grid-cols-2">
          {rules.map((r, i) => (
            <li key={i} className="flex items-start gap-2 rounded-xl border border-white/10 px-4 py-3 text-sm text-white/75">
              <Icon name="check" size={16} className="mt-0.5 shrink-0 text-brand" /> {r}
            </li>
          ))}
        </ul>
      </section>

      <ContactBox supportEmail={supportEmail} whatsapp={whatsapp} />
    </div>
  );
}

function ContactBox({ supportEmail, whatsapp }: { supportEmail: string; whatsapp: string }) {
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  return (
    <section className="rounded-2xl border border-white/10 bg-surface p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wide"><Icon name="bell" size={16} className="text-brand" /> ¿No se resuelve?</h2>
          <p className="mt-1 text-sm text-white/60">Cuéntanos qué pasa. Respondemos en menos de 24 h laborables.</p>
        </div>
        <div className="flex gap-2">
          {whatsapp && <a href={`https://wa.me/${whatsapp.replace(/\D/g, "")}`} target="_blank" rel="noreferrer" className="btn-secondary text-xs"><Icon name="whatsapp" size={14} /> WhatsApp</a>}
          <a href={`mailto:${supportEmail}`} className="btn-ghost text-xs">{supportEmail}</a>
        </div>
      </div>
      <form
        className="mt-4 grid gap-3 sm:grid-cols-[220px_1fr_auto]"
        onSubmit={(e) => {
          e.preventDefault();
          start(async () => {
            const r = await sendHelpMessage({ subject, message });
            setMsg(r.ok ? { ok: true, text: "Enviado. Te respondemos por email." } : { ok: false, text: r.error ?? "Error" });
            if (r.ok) {
              setSubject("");
              setMessage("");
            }
          });
        }}
      >
        <select className="input" value={subject} onChange={(e) => setSubject(e.target.value)} required>
          <option value="">Tema…</option>
          {["Cobro o factura", "Campaña o vídeo", "Verificar cuenta", "Mi perfil o precio", "Referidos", "Otra cosa"].map((t) => (<option key={t} value={t}>{t}</option>))}
        </select>
        <input className="input" placeholder="Cuéntanos qué pasa" value={message} onChange={(e) => setMessage(e.target.value)} required minLength={10} />
        <button className="btn-primary text-xs" disabled={pending}>{pending ? "Enviando…" : "Abrir incidencia"}</button>
        {msg && <p className={`text-sm sm:col-span-3 ${msg.ok ? "text-ok" : "text-danger"}`}>{msg.text}</p>}
      </form>
    </section>
  );
}
