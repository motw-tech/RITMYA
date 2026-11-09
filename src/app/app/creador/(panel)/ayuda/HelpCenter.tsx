"use client";
import { useEffect, useId, useMemo, useRef, useState, useTransition } from "react";
import { Icon } from "@/components/app/icons";
import { FormMessage } from "@/components/app/creator/FormMessage";
import type { HelpFaq, HelpGuide } from "@/lib/panel-content";
import type { Msg } from "@/lib/creator/result";
import { sendHelpMessage } from "./actions";

const QUICK = ["cobro", "factura", "verificar cuenta", "vídeo rechazado", "premios", "referidos", "precio"];
const TOPICS = ["Cobro o factura", "Campaña o vídeo", "Verificar cuenta", "Mi perfil o precio", "Referidos", "Otra cosa"];

/** Minúsculas y sin tildes: «video rechazado» encuentra «vídeo rechazado» y al revés. */
const fold = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export function HelpCenter({ faq, guides, rules, supportEmail, whatsapp }: { faq: HelpFaq[]; guides: HelpGuide[]; rules: string[]; supportEmail: string; whatsapp: string }) {
  const id = useId();
  const [q, setQ] = useState("");
  const categories = useMemo(() => [...new Set(faq.map((f) => f.category))], [faq]);
  const [cat, setCat] = useState<string>(categories[0] ?? "");
  const term = fold(q.trim());
  const list = term ? faq.filter((f) => fold(f.q + " " + f.a + " " + f.category).includes(term)) : faq.filter((f) => f.category === cat);
  // Solo las guías con contenido (o enlace) se ofrecen (#126).
  const useful = useMemo(() => guides.filter((g) => g.href || (g.text ?? "").trim().length > 80), [guides]);
  const guideSections = useMemo(() => [...new Set(useful.map((g) => g.section))], [useful]);
  const [openGuide, setOpenGuide] = useState<HelpGuide | null>(null);
  const guideRef = useRef<HTMLDivElement>(null);
  // Al abrir una guía, el foco va a su contenido (que se pinta al final de la sección) (#128).
  useEffect(() => {
    if (openGuide) guideRef.current?.focus();
  }, [openGuide]);

  return (
    <div className="space-y-8">
      <div role="search">
        <label htmlFor={`${id}-q`} className="relative block">
          <span className="sr-only">Buscar en la ayuda</span>
          <Icon name="search" size={18} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-dim" />
          <input id={`${id}-q`} type="search" className="input !rounded-full !py-3 !pl-11 text-base" placeholder="Busca: cobro, verificar cuenta, vídeo rechazado…" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {QUICK.map((t) => (
            <button key={t} type="button" className="vz-text-btn rounded-full border border-white/10 px-2.5 py-1 text-[11px] text-subtle hover:border-brand hover:text-white" onClick={() => setQ(t)}>{t}</button>
          ))}
        </div>
      </div>

      <section aria-labelledby={`${id}-faq`}>
        <h2 id={`${id}-faq`} className="mb-3 flex items-center gap-2 text-sm font-bold uppercase tracking-wide"><Icon name="help" size={16} className="text-brand" /> Preguntas frecuentes</h2>
        {!term && (
          <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label="Categorías">
            {categories.map((c) => (
              <button key={c} type="button" className="vz-chip" data-on={c === cat} aria-pressed={c === cat} onClick={() => setCat(c)}>
                {c} <span className="text-dim">{faq.filter((f) => f.category === c).length}</span>
              </button>
            ))}
          </div>
        )}
        <div aria-live="polite">
          {list.length ? (
            <div className="divide-y divide-white/10 rounded-2xl border border-white/10 bg-surface">
              {list.map((f) => (
                <details key={f.q} className="group px-5">
                  <summary className="flex items-center justify-between gap-4 py-4 text-sm font-semibold">
                    <span>{f.q}</span>
                    <Icon name="chevron" size={16} className="vz-acc-icon shrink-0 text-dim transition" />
                  </summary>
                  <div className="pb-4 text-sm leading-relaxed text-white/75">{f.a}</div>
                </details>
              ))}
            </div>
          ) : (
            <p className="rounded-2xl border border-dashed border-white/15 px-5 py-8 text-center text-sm text-subtle">Nada con “{q}”. Prueba con otra palabra o escríbenos abajo.</p>
          )}
        </div>
      </section>

      {useful.length > 0 && (
        <section aria-labelledby={`${id}-guides`}>
          <h2 id={`${id}-guides`} className="mb-3 flex items-center gap-2 text-sm font-bold uppercase tracking-wide"><Icon name="videos" size={16} className="text-brand" /> Guías</h2>
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {guideSections.map((sec) => (
              <div key={sec} className="rounded-2xl border border-white/10 bg-surface p-4">
                <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-dim">{sec}</h3>
                <ul className="divide-y divide-white/10">
                  {useful.filter((g) => g.section === sec).map((g) => (
                    <li key={g.title}>
                      {g.href ? (
                        <a href={g.href} className="flex items-center justify-between gap-2 py-2 text-sm hover:text-brand"><span>{g.title}</span><Icon name="arrow" size={14} className="text-dim" /></a>
                      ) : (
                        <button type="button" className="flex w-full items-center justify-between gap-2 py-2 text-left text-sm hover:text-brand" aria-expanded={openGuide?.title === g.title} aria-controls={`${id}-guide`} onClick={() => setOpenGuide(openGuide?.title === g.title ? null : g)}><span>{g.title}</span><Icon name="arrow" size={14} className="text-dim" /></button>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          {openGuide && (
            <div id={`${id}-guide`} ref={guideRef} tabIndex={-1} className="mt-4 rounded-2xl border border-brand/30 bg-brand/5 p-5 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-brand" role="region" aria-label={openGuide.title}>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-brand">{openGuide.section}</p>
                  <h3 className="mt-1 text-base font-bold">{openGuide.title}</h3>
                </div>
                <button type="button" className="vz-text-btn text-dim hover:text-white" onClick={() => setOpenGuide(null)} aria-label="Cerrar la guía"><Icon name="close" size={18} /></button>
              </div>
              <p className="mt-3 whitespace-pre-line leading-relaxed text-white/75">{openGuide.text}</p>
            </div>
          )}
        </section>
      )}

      <section aria-labelledby={`${id}-rules`}>
        <h2 id={`${id}-rules`} className="mb-3 flex items-center gap-2 text-sm font-bold uppercase tracking-wide"><Icon name="shield" size={16} className="text-brand" /> Normas</h2>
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
  const id = useId();
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  return (
    <section className="rounded-2xl border border-white/10 bg-surface p-5 sm:p-6" aria-labelledby={`${id}-title`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id={`${id}-title`} className="flex items-center gap-2 text-sm font-bold uppercase tracking-wide"><Icon name="bell" size={16} className="text-brand" /> ¿No se resuelve?</h2>
          <p className="mt-1 text-sm text-subtle">Cuéntanos qué pasa. Respondemos en menos de 24 h laborables.</p>
        </div>
        <div className="flex gap-2">
          {whatsapp && <a href={`https://wa.me/${whatsapp.replace(/\D/g, "")}`} target="_blank" rel="noreferrer noopener" className="btn-secondary text-xs"><Icon name="whatsapp" size={14} /> WhatsApp</a>}
          <a href={`mailto:${supportEmail}`} className="btn-ghost text-xs">{supportEmail}</a>
        </div>
      </div>
      <form
        className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-[220px_minmax(0,1fr)]"
        onSubmit={(e) => {
          e.preventDefault();
          start(async () => {
            const r = await sendHelpMessage({ subject, message });
            setMsg(r.ok ? { ok: true, text: "Enviado. Te respondemos por email." } : { ok: false, text: r.error ?? "No se ha podido enviar." });
            if (r.ok) {
              setSubject("");
              setMessage("");
            }
          });
        }}
      >
        <div>
          <label htmlFor={`${id}-subject`} className="label">Tema</label>
          <select id={`${id}-subject`} className="input" value={subject} onChange={(e) => setSubject(e.target.value)} required>
            <option value="">Elige…</option>
            {TOPICS.map((t) => (<option key={t} value={t}>{t}</option>))}
          </select>
        </div>
        <div>
          <label htmlFor={`${id}-message`} className="label">Tu mensaje</label>
          <textarea id={`${id}-message`} className="input min-h-28" placeholder="Cuéntanos qué pasa" value={message} onChange={(e) => setMessage(e.target.value)} required minLength={10} maxLength={3000} rows={5} />
          <p className="help text-right">{message.length}/3000</p>
        </div>
        <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
          <button className="btn-primary text-xs" disabled={pending}>{pending ? "Enviando…" : "Abrir incidencia"}</button>
          <FormMessage msg={msg} />
        </div>
      </form>
    </section>
  );
}
