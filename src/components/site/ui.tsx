import Link from "next/link";
import type { ReactNode } from "react";
import { isExternalHref, isSafeHref } from "@/lib/site-content";

/*
  Piezas de la web pública (rediseño del 11/11/2026): editorial y oscura. Cada sección lleva una etiqueta numerada en
  mono («01 · PARA QUIÉN ES»), un titular grande con la parte clave en cursiva naranja y, al lado, su explicación.
  Los estilos están en globals.css, dentro de [data-site].
*/

export function Container({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`mx-auto w-full max-w-[1240px] px-4 sm:px-8 ${className}`}>{children}</div>;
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

/** Flecha de los botones y enlaces. */
export function Arrow({ dir = "right", className = "" }: { dir?: "right" | "up-right" | "down"; className?: string }) {
  const d = dir === "up-right" ? "M7 17L17 7M9 7h8v8" : dir === "down" ? "M12 5v14M6 13l6 6 6-6" : "M5 12h14M13 6l6 6-6 6";
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      <path d={d} />
    </svg>
  );
}

/** Etiqueta de sección en mono: «01 · PARA QUIÉN ES». */
export function Kicker({ n, children, className = "" }: { n?: string | number; children: ReactNode; className?: string }) {
  const num = typeof n === "number" ? String(n).padStart(2, "0") : n;
  return (
    <p className={`r-mono r-kicker ${className}`}>
      {num && <span>{num}</span>}
      {num && <span aria-hidden>·</span>}
      <span>{children}</span>
    </p>
  );
}

/**
 * Parte en cursiva de un titular editable que no la indica: lo que va tras la última coma («Del brief al cobro,
 * <em>sin esperas.</em>») o, sin coma, las dos últimas palabras. Titulares de una o dos palabras, sin cursiva.
 */
export function splitTitle(t: string): { title: string; accent?: string } {
  const text = t.trim();
  const comma = text.lastIndexOf(",");
  if (comma > 0 && comma < text.length - 3) return { title: text.slice(0, comma + 1), accent: text.slice(comma + 1).trim() };
  const words = text.split(/\s+/);
  if (words.length < 4) return { title: text };
  return { title: words.slice(0, -2).join(" "), accent: words.slice(-2).join(" ") };
}

/** Titular con la parte clave en cursiva naranja: «Tu sound en <em>cuentas reales.</em>». */
export function Headline({ as: Tag = "h2", title, accent, className = "" }: { as?: "h1" | "h2" | "h3"; title?: ReactNode; accent?: ReactNode; className?: string }) {
  return (
    <Tag className={className}>
      {title}
      {title && accent ? " " : null}
      {accent && <em className="r-accent">{accent}</em>}
    </Tag>
  );
}

/** Cabecera de sección: etiqueta y titular a la izquierda, explicación a la derecha (en móvil, debajo). */
export function SectionHead({ n, eyebrow, title, accent, intro, className = "" }: { n?: string | number; eyebrow?: string; title?: ReactNode; accent?: ReactNode; intro?: ReactNode; className?: string }) {
  if (!eyebrow && !title && !intro) return null;
  if (typeof title === "string" && accent === undefined) ({ title, accent } = splitTitle(title));
  return (
    <div className={`grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-end lg:gap-10 ${className}`} data-reveal>
      <div className="lg:col-span-8">
        {eyebrow && <Kicker n={n}>{eyebrow}</Kicker>}
        {(title || accent) && <Headline title={title} accent={accent} className="mt-5 text-[2.6rem] sm:text-6xl lg:text-[4.1rem]" />}
      </div>
      {intro && <div className="text-lg leading-relaxed text-muted lg:col-span-4 lg:pb-2">{intro}</div>}
    </div>
  );
}

export function Section({ n, eyebrow, title, accent, intro, children, className = "", id }: { n?: string | number; eyebrow?: string; title?: ReactNode; accent?: ReactNode; intro?: ReactNode; children?: ReactNode; className?: string; id?: string }) {
  return (
    <section id={id} className={`r-rule scroll-mt-20 py-16 sm:py-24 ${className}`}>
      <Container>
        <SectionHead n={n} eyebrow={eyebrow} title={title} accent={accent} intro={intro} className={children ? "mb-12 sm:mb-16" : ""} />
        {children}
      </Container>
    </section>
  );
}

/** Cabecera de página: etiqueta, titular enorme, entradilla y botones, sobre la rejilla de puntos. */
export function Hero({ eyebrow, title, accent, intro, children }: { eyebrow?: string; title: ReactNode; accent?: ReactNode; intro?: string; children?: ReactNode }) {
  if (typeof title === "string" && accent === undefined) ({ title, accent } = splitTitle(title));
  return (
    <section className="relative overflow-hidden">
      <div aria-hidden className="r-dots absolute inset-0 [mask-image:linear-gradient(to_bottom,black,transparent_85%)]" />
      <div aria-hidden className="r-glow absolute inset-0" />
      <Container className="relative pb-14 pt-16 sm:pb-20 sm:pt-24">
        <div className="max-w-4xl">
          {eyebrow && <Kicker>{eyebrow}</Kicker>}
          <Headline as="h1" title={title} accent={accent} className="mt-6 text-[2.9rem] sm:text-7xl lg:text-[5.4rem]" />
          {intro && <p className="mt-7 max-w-2xl text-lg leading-relaxed text-muted sm:text-xl">{intro}</p>}
          {children && <div className="mt-9 flex flex-wrap gap-3">{children}</div>}
        </div>
      </Container>
    </section>
  );
}

/** Lista numerada en tarjetas finas (01, 02…). */
export function Features({ items, cols = 3 }: { items: { title: string; text: string }[]; cols?: 2 | 3 }) {
  return (
    <ul className={`grid gap-4 ${cols === 3 ? "md:grid-cols-2 lg:grid-cols-3" : "md:grid-cols-2"}`}>
      {items.map((f, i) => (
        <li key={f.title} className="r-card r-card-hover flex flex-col" data-reveal data-reveal-delay={String(Math.min(i, 6) * 70)}>
          <span className="r-mono text-xs text-brand-ink">{String(i + 1).padStart(2, "0")}</span>
          <h3 className="mt-6 text-2xl leading-tight">{f.title}</h3>
          <p className="mt-3 text-base leading-relaxed text-muted">{f.text}</p>
        </li>
      ))}
    </ul>
  );
}

/** Pasos numerados en filas: número grande en mono a la izquierda, título y texto a la derecha. */
export function NumberedRows({ items }: { items: { title: string; text: ReactNode; tag?: string }[] }) {
  return (
    <ol className="border-b border-[var(--rule)]">
      {items.map((s, i) => (
        <li key={i} className="grid grid-cols-[3.5rem_minmax(0,1fr)] gap-4 border-t border-[var(--rule)] py-7 sm:grid-cols-[6rem_minmax(0,1fr)_minmax(0,1.3fr)] sm:gap-8 sm:py-9" data-reveal data-reveal-delay={String(Math.min(i, 6) * 60)}>
          <span className="r-mono pt-1 text-sm text-brand-ink">{String(i + 1).padStart(2, "0")}</span>
          <div>
            <h3 className="text-2xl leading-tight sm:text-3xl">{s.title}</h3>
            {s.tag && <p className="r-mono mt-3 text-[11px] text-muted">{s.tag}</p>}
          </div>
          <div className="col-start-2 text-base leading-relaxed text-muted sm:col-start-auto sm:text-lg">{s.text}</div>
        </li>
      ))}
    </ol>
  );
}

export function Faq({ items, eyebrow = "Preguntas frecuentes", title = "¿Qué necesitas", highlight = "saber?", n }: { items: { q: string; a: string }[]; eyebrow?: string; title?: string; highlight?: string; n?: string | number }) {
  return (
    <div className="grid grid-cols-1 gap-12 lg:grid-cols-12 lg:gap-10">
      <div className="lg:col-span-5" data-reveal>
        {eyebrow && <Kicker n={n}>{eyebrow}</Kicker>}
        <Headline title={title} accent={highlight} className="mt-5 text-[2.6rem] sm:text-6xl" />
        <p className="mt-8 max-w-sm text-lg text-muted">¿No encuentras tu respuesta? Escríbenos y te contestamos en el día.</p>
        <Link href="/contacto" className="btn-secondary mt-6">
          Contactar <Arrow />
        </Link>
      </div>
      <div className="vz-faq border-b border-[var(--rule)] lg:col-span-7">
        {items.map((f, i) => (
          <details key={f.q} className="group border-t border-[var(--rule)] py-6" open={i === 0} data-reveal data-reveal-delay={String(Math.min(i, 8) * 60)}>
            <summary className="flex cursor-pointer list-none items-start gap-5 text-lg font-medium sm:text-xl">
              <span className="r-mono w-8 shrink-0 pt-1.5 text-xs text-brand-ink">{String(i + 1).padStart(2, "0")}</span>
              <span className="flex-1">{f.q}</span>
              <span className="vz-faq-icon mt-1 shrink-0 text-foreground" aria-hidden>
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
              </span>
            </summary>
            <div>
              <p className="ml-[3.25rem] mt-4 max-w-2xl text-base leading-relaxed text-muted sm:text-lg">{f.a}</p>
            </div>
          </details>
        ))}
      </div>
    </div>
  );
}

/** Banda final: titular grande con cursiva naranja, texto y botones, en un panel con halo de marca. */
export function CtaBand({ title, accent, text, primary, secondary }: { title: string; accent?: string; text?: string; primary: { href: string; label: string }; secondary?: { href: string; label: string } }) {
  return (
    <section className="r-rule py-16 sm:py-24">
      <Container>
        <div className="relative overflow-hidden rounded-[var(--radius-card)] border border-[var(--rule)] bg-[var(--surface)] px-6 py-12 sm:px-12 sm:py-16" data-reveal>
          <div aria-hidden className="r-dots absolute inset-0 opacity-70" />
          <div aria-hidden className="absolute inset-0 bg-[radial-gradient(ellipse_70%_80%_at_100%_100%,color-mix(in_srgb,var(--brand)_22%,transparent),transparent_70%)]" />
          <div className="relative grid gap-8 lg:grid-cols-12 lg:items-end">
            <div className="lg:col-span-8">
              <Headline title={title} accent={accent} className="text-4xl sm:text-6xl" />
              {text && <p className="mt-5 max-w-xl text-lg text-muted">{text}</p>}
            </div>
            <div className="flex flex-wrap gap-3 lg:col-span-4 lg:justify-end">
              {primary.label && primary.href && (
                <SiteLink href={primary.href} className="btn-primary btn-lg">
                  {primary.label} <Arrow dir="up-right" />
                </SiteLink>
              )}
              {secondary?.label && secondary.href && (
                <SiteLink href={secondary.href} className="btn-secondary btn-lg">
                  {secondary.label}
                </SiteLink>
              )}
            </div>
          </div>
        </div>
      </Container>
    </section>
  );
}
