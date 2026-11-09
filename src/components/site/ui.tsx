import Link from "next/link";
import type { ReactNode } from "react";
import { isExternalHref, isSafeHref } from "@/lib/site-content";

export function Container({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`mx-auto max-w-6xl px-4 sm:px-6 ${className}`}>{children}</div>;
}

/**
 * Enlace editable desde el admin: rutas internas con Link, externas en pestaña nueva con rel seguro,
 * mailto:/tel: como <a>. Un destino vacío o no permitido no se pinta como enlace (nunca href="#").
 */
export function SiteLink({ href, className, children }: { href: string; className?: string; children: ReactNode }) {
  if (!href || !isSafeHref(href)) return <span className={className}>{children}</span>;
  if (isExternalHref(href))
    return (
      <a href={href} className={className} target="_blank" rel="noopener noreferrer">
        {children}
      </a>
    );
  if (/^(mailto|tel):/i.test(href))
    return (
      <a href={href} className={className}>
        {children}
      </a>
    );
  return (
    <Link href={href} className={className}>
      {children}
    </Link>
  );
}

export function Section({ eyebrow, title, intro, children, className = "", id }: { eyebrow?: string; title?: string; intro?: string; children?: ReactNode; className?: string; id?: string }) {
  return (
    <section id={id} className={`scroll-mt-16 py-16 sm:py-20 ${className}`}>
      <Container>
        {(eyebrow || title || intro) && (
          <div className="mb-10 max-w-2xl" data-reveal>
            {eyebrow && <p className="eyebrow">{eyebrow}</p>}
            {title && <h2 className="mt-2 text-3xl font-bold sm:text-4xl">{title}</h2>}
            {intro && <p className="mt-4 text-lg text-muted">{intro}</p>}
          </div>
        )}
        {children}
      </Container>
    </section>
  );
}

export function Hero({ eyebrow, title, intro, children }: { eyebrow?: string; title: ReactNode; intro?: string; children?: ReactNode }) {
  return (
    <section className="relative overflow-hidden pt-16 sm:pt-24">
      <Echo />
      <Container>
        <div className="max-w-3xl">
          {eyebrow && <p className="eyebrow">{eyebrow}</p>}
          <h1 className="mt-3 text-4xl font-bold leading-[1.05] sm:text-6xl">{title}</h1>
          {intro && <p className="mt-6 max-w-2xl text-lg text-muted sm:text-xl">{intro}</p>}
          {children && <div className="mt-8 flex flex-wrap gap-3">{children}</div>}
        </div>
      </Container>
    </section>
  );
}

/** Recurso gráfico de "eco": círculos repetidos con opacidad decreciente. Decorativo. */
export function Echo() {
  return (
    <div aria-hidden className="pointer-events-none absolute -right-56 -top-32 h-[420px] w-[420px] opacity-40 sm:-right-10 sm:-top-24 sm:opacity-100">
      {[0, 1, 2, 3, 4].map((i) => (
        <div
          key={i}
          className="absolute rounded-full border-2 border-brand"
          style={{ inset: i * 36, opacity: 0.55 - i * 0.1 }}
        />
      ))}
    </div>
  );
}

export function Features({ items, cols = 3 }: { items: { title: string; text: string }[]; cols?: 2 | 3 }) {
  return (
    <ul className={`grid gap-6 ${cols === 3 ? "md:grid-cols-3" : "md:grid-cols-2"}`}>
      {items.map((f) => (
        <li key={f.title} className="card">
          <h3 className="text-lg font-semibold">{f.title}</h3>
          <p className="mt-2 text-sm text-muted">{f.text}</p>
        </li>
      ))}
    </ul>
  );
}

export function Faq({ items, eyebrow = "Preguntas frecuentes", title = "¿Qué necesitas", highlight = "saber?" }: { items: { q: string; a: string }[]; eyebrow?: string; title?: string; highlight?: string }) {
  return (
    <div className="grid grid-cols-1 gap-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)] lg:gap-20">
      <div>
        <div data-reveal>
          {eyebrow && (
            <p className="inline-flex items-center gap-2 text-base font-medium text-foreground">
              <span className="flex h-6 w-6 items-center justify-center rounded-full border-2 border-brand text-brand-ink" aria-hidden>
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round"><path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .9-1 1.7M12 17h.01" /></svg>
              </span>
              {eyebrow}
            </p>
          )}
          <h2 className="mt-4 text-5xl font-bold leading-[1.0] tracking-tight sm:text-6xl">
            {title}
            {highlight && (
              <>
                <br />
                <span className="text-brand-display">{highlight}</span>
              </>
            )}
          </h2>
        </div>
        <div className="mt-20 lg:mt-32" data-reveal data-reveal-delay="150">
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-brand text-white" aria-hidden>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1.2-4.4A8 8 0 1 1 21 12z" /></svg>
          </span>
          <p className="mt-6 text-xl font-medium sm:text-2xl">¿No encuentras tu respuesta?</p>
          <Link href="/contacto" className="mt-5 inline-flex items-center justify-center rounded-full bg-foreground px-7 py-3.5 text-base font-semibold text-white shadow-lg transition hover:bg-foreground/90 active:scale-[.98] motion-reduce:transition-none">
            Contáctanos
          </Link>
        </div>
      </div>
      <div className="vz-faq">
        {items.map((f, i) => (
          <details key={f.q} className="group border-b border-border/70 py-6 first:pt-0 sm:py-7" open={i === 0} data-reveal data-reveal-delay={String(Math.min(i, 8) * 90)}>
            <summary className="flex cursor-pointer list-none items-center justify-between gap-6 text-lg font-medium sm:text-xl">
              {f.q}
              <span className="vz-faq-icon shrink-0 text-foreground" aria-hidden>
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
              </span>
            </summary>
            <div>
              <p className="mt-4 max-w-2xl text-base leading-relaxed text-muted sm:text-lg">{f.a}</p>
            </div>
          </details>
        ))}
      </div>
    </div>
  );
}

export function CtaBand({ title, text, primary, secondary }: { title: string; text?: string; primary: { href: string; label: string }; secondary?: { href: string; label: string } }) {
  return (
    <Container className="py-8">
      <div className="rounded-[var(--radius-card)] bg-foreground px-6 py-10 text-white sm:px-10" data-reveal>
        <h2 className="text-2xl font-bold sm:text-3xl">{title}</h2>
        {text && <p className="mt-2 max-w-xl text-white/75">{text}</p>}
        <div className="mt-6 flex flex-wrap gap-3">
          {primary.label && primary.href && (
            <SiteLink href={primary.href} className="btn-primary">
              {primary.label}
            </SiteLink>
          )}
          {secondary?.label && secondary.href && (
            <SiteLink href={secondary.href} className="btn border border-white/30 text-white hover:bg-white/10">
              {secondary.label}
            </SiteLink>
          )}
        </div>
      </div>
    </Container>
  );
}
