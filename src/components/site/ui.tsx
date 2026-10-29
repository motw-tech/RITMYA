import Link from "next/link";
import type { ReactNode } from "react";

export function Container({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`mx-auto max-w-6xl px-4 sm:px-6 ${className}`}>{children}</div>;
}

export function Section({ eyebrow, title, intro, children, className = "", id }: { eyebrow?: string; title?: string; intro?: string; children?: ReactNode; className?: string; id?: string }) {
  return (
    <section id={id} className={`py-16 sm:py-20 ${className}`}>
      <Container>
        {(eyebrow || title || intro) && (
          <div className="mb-10 max-w-2xl">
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

export function Steps({ steps }: { steps: { n: string; title: string; text: string }[] }) {
  return (
    <ol className="grid gap-6 md:grid-cols-3">
      {steps.map((s) => (
        <li key={s.n} className="card">
          <span className="font-display text-4xl font-bold text-brand">{s.n}</span>
          <h3 className="mt-3 text-lg font-semibold">{s.title}</h3>
          <p className="mt-2 text-sm text-muted">{s.text}</p>
        </li>
      ))}
    </ol>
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

export function Faq({ items }: { items: { q: string; a: string }[] }) {
  return (
    <div className="divide-y divide-border rounded-[var(--radius-card)] border border-border bg-surface">
      {items.map((f) => (
        <details key={f.q} className="group px-6 py-4">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-base font-medium">
            {f.q}
            <span className="text-brand transition group-open:rotate-45" aria-hidden>
              +
            </span>
          </summary>
          <p className="mt-3 text-sm text-muted">{f.a}</p>
        </details>
      ))}
    </div>
  );
}

export function CtaBand({ title, text, primary, secondary }: { title: string; text?: string; primary: { href: string; label: string }; secondary?: { href: string; label: string } }) {
  return (
    <Container className="py-8">
      <div className="rounded-[var(--radius-card)] bg-foreground px-6 py-10 text-white sm:px-10">
        <h2 className="text-2xl font-bold sm:text-3xl">{title}</h2>
        {text && <p className="mt-2 max-w-xl text-white/75">{text}</p>}
        <div className="mt-6 flex flex-wrap gap-3">
          <Link href={primary.href} className="btn-primary">
            {primary.label}
          </Link>
          {secondary && (
            <Link href={secondary.href} className="btn border border-white/30 text-white hover:bg-white/10">
              {secondary.label}
            </Link>
          )}
        </div>
      </div>
    </Container>
  );
}

export function Stat({ value, label }: { value: string; label: string }) {
  return (
    <div>
      <div className="font-display text-3xl font-bold sm:text-4xl">{value}</div>
      <div className="mt-1 text-sm text-muted">{label}</div>
    </div>
  );
}
