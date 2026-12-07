"use client";
import { useEffect, useId, useMemo, useRef, useState, useTransition } from "react";
import { Icon } from "@/components/app/icons";
import { FormMessage } from "@/components/app/creator/FormMessage";
import type { HelpFaq, HelpGuide } from "@/lib/panel-content";
import type { Msg } from "@/lib/creator/result";
import { sendHelpMessage } from "./actions";

const TOPICS = ["Cobro o factura", "Campaña o vídeo", "Verificar cuenta", "Mi perfil o precio", "Referidos", "Otra cosa"];

/** Minúsculas y sin tildes: «video rechazado» encuentra «vídeo rechazado» y al revés. */
const fold = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/**
 * Ayuda con el sistema Papel (web y app, diseño del 26/11/2026). Web: dos columnas (búsqueda, preguntas, normas y guías a
 * la izquierda; «Abrir incidencia» a la derecha). App: una columna en el mismo orden. Las preguntas van en una sola
 * lista (la búsqueda también mira la categoría) con la primera abierta.
 */
export function HelpCenter({ faq, guides, rules, supportEmail, whatsapp, incidents }: { faq: HelpFaq[]; guides: HelpGuide[]; rules: string[]; supportEmail: string; whatsapp: string; /** «Tus incidencias» (C14), bajo «Abrir incidencia». */ incidents?: React.ReactNode }) {
  const id = useId();
  const [q, setQ] = useState("");
  const term = fold(q.trim());
  const list = term ? faq.filter((f) => fold(f.q + " " + f.a + " " + f.category).includes(term)) : faq;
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
    <div className="flex flex-col gap-5 md:grid md:grid-cols-[minmax(0,1fr)_minmax(0,300px)] md:items-start">
      <div className="space-y-5">
        <div role="search">
          <label htmlFor={`${id}-q`} className="sr-only">Buscar en la ayuda</label>
          <input id={`${id}-q`} type="search" className="input !min-h-[46px] !rounded-xl" placeholder="Buscar en la ayuda" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>

        <section aria-labelledby={`${id}-faq`}>
          <h2 id={`${id}-faq`} className="sr-only">Preguntas frecuentes</h2>
          <div aria-live="polite">
            {list.length ? (
              <div className="vz-app-card divide-y divide-border">
                {list.map((f, i) => (
                  <details key={`${f.category}-${f.q}`}className="group px-4 md:px-5" open={i === 0}>
                    <summary className="flex items-center justify-between gap-4 py-4 text-[15px] font-bold">
                      <span>{f.q}</span>
                      <span aria-hidden="true" className="shrink-0 text-xl font-semibold leading-none text-muted"><span className="group-open:hidden">+</span><span className="hidden group-open:inline">−</span></span>
                    </summary>
                    <div className="-mt-1 pb-4 text-sm leading-relaxed text-muted">{f.a}</div>
                  </details>
                ))}
              </div>
            ) : (
              <p className="rounded-xl border border-dashed border-border px-5 py-8 text-center text-sm text-muted">Nada con “{q}”. Prueba con otra palabra o escríbenos.</p>
            )}
          </div>
        </section>

        <section className="vz-app-card p-4 md:p-5" aria-labelledby={`${id}-rules`}>
          <h2 id={`${id}-rules`} className="text-[17px] font-extrabold tracking-tight">Normas</h2>
          <ul className="mt-3 space-y-2.5">
            {rules.map((r, i) => (
              <li key={i} className="flex items-start gap-3 text-sm">
                <span aria-hidden="true" className="mt-[7px] h-1.5 w-1.5 shrink-0 bg-brand" />
                <span>{r}</span>
              </li>
            ))}
          </ul>
        </section>

        {useful.length > 0 && (
          <section className="vz-app-card p-4 md:p-5" aria-labelledby={`${id}-guides`}>
            <h2 id={`${id}-guides`} className="text-[17px] font-extrabold tracking-tight">Guías</h2>
            <div className="mt-2 grid gap-x-6 gap-y-3 md:grid-cols-2">
              {guideSections.map((sec) => (
                <div key={sec}>
                  <h3 className="mt-1 text-xs font-semibold text-muted">{sec}</h3>
                  <ul className="divide-y divide-border">
                    {useful.filter((g) => g.section === sec).map((g) => (
                      <li key={g.title}>
                        {g.href ? (
                          <a href={g.href} className="flex min-h-11 items-center justify-between gap-2 py-2 text-sm font-semibold hover:text-brand-ink"><span>{g.title}</span><Icon name="arrow" size={14} className="shrink-0 text-muted" /></a>
                        ) : (
                          <button type="button" className="flex min-h-11 w-full items-center justify-between gap-2 py-2 text-left text-sm font-semibold hover:text-brand-ink" aria-expanded={openGuide?.title === g.title} aria-controls={`${id}-guide`} onClick={() => setOpenGuide(openGuide?.title === g.title ? null : g)}><span>{g.title}</span><Icon name="arrow" size={14} className="shrink-0 text-muted" /></button>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
            {openGuide && (
              <div id={`${id}-guide`} ref={guideRef} tabIndex={-1} className="mt-4 rounded-xl border border-border bg-foreground/[0.03] p-4 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-brand" role="region" aria-label={openGuide.title}>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold text-brand-ink">{openGuide.section}</p>
                    <h3 className="mt-1 text-base font-bold">{openGuide.title}</h3>
                  </div>
                  <button type="button" className="vz-text-btn text-muted hover:text-foreground" onClick={() => setOpenGuide(null)} aria-label="Cerrar la guía"><Icon name="close" size={18} /></button>
                </div>
                <p className="mt-3 whitespace-pre-line leading-relaxed text-foreground/80">{openGuide.text}</p>
              </div>
            )}
          </section>
        )}
      </div>

      <div className="space-y-5">
        <ContactBox supportEmail={supportEmail} whatsapp={whatsapp} />
        {incidents}
      </div>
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
    <section className="vz-app-card p-4 md:p-5" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} className="text-[17px] font-extrabold tracking-tight">Abrir incidencia</h2>
      <p className="mt-1 text-sm text-muted">Respondemos en menos de 24 h laborables.</p>
      <form
        className="mt-4 space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          // El tema antes era un <select required>; con los chips se avisa igual que el servidor.
          if (!subject) return setMsg({ ok: false, text: "Elige un tema." });
          start(async () => {
            const r = await sendHelpMessage({ subject, message });
            setMsg(r.ok ? { ok: true, text: "Enviado. Te respondemos aquí, en Tus incidencias, y por email." } : { ok: false, text: r.error ?? "No se ha podido enviar." });
            if (r.ok) {
              setSubject("");
              setMessage("");
            }
          });
        }}
      >
        <fieldset>
          <legend className="sr-only">Tema</legend>
          <div className="grid grid-cols-2 gap-2">
            {TOPICS.map((t) => (
              <button
                key={t}
                type="button"
                className="vz-app-chip justify-center !whitespace-normal !px-2 text-center leading-tight md:!h-auto md:min-h-10 md:!text-[13px]"
                data-on={subject === t}
                aria-pressed={subject === t}
                onClick={() => {
                  setSubject(t);
                  setMsg(null);
                }}
              >
                {t}
              </button>
            ))}
          </div>
        </fieldset>
        <div>
          <label htmlFor={`${id}-message`} className="label">Cuéntanos qué pasa</label>
          <textarea id={`${id}-message`} className="input min-h-[120px]" value={message} onChange={(e) => setMessage(e.target.value)} required minLength={10} maxLength={3000} rows={5} />
          <p className="help text-right">{message.length}/3000</p>
        </div>
        <button className="vz-app-btn w-full md:!min-h-11 md:!rounded-xl md:!text-[15px]" disabled={pending}>{pending ? "Enviando…" : "Enviar incidencia"}</button>
        <FormMessage msg={msg} />
      </form>
      <p className="mt-4 text-center text-sm text-muted">
        O escríbenos a <a href={`mailto:${supportEmail}`} className="break-all font-semibold text-brand-ink hover:underline">{supportEmail}</a>
        {whatsapp && <> o por <a href={`https://wa.me/${whatsapp.replace(/\D/g, "")}`} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 font-semibold text-brand-ink hover:underline"><Icon name="whatsapp" size={14} /> WhatsApp</a></>}
      </p>
    </section>
  );
}
