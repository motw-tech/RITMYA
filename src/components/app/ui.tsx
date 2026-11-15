import Link from "next/link";
import type { ReactNode } from "react";
import type { ReviewStatus } from "@/lib/database.types";
import { reviewStatusLabel } from "@/lib/admin-labels";

/**
 * Cabecera de página. En las fichas (estilo Attio): miga de pan para volver a la lista (`back`) y los datos clave en una
 * fila de «etiqueta valor» (`meta`) en lugar de una frase.
 */
export function PageTitle({ title, intro, actions, back, meta }: { title: string; intro?: string; actions?: ReactNode; back?: { href: string; label: string }; meta?: { label: string; value: ReactNode }[] }) {
  return (
    <div className="mb-6">
      {back && (
        <nav aria-label="Miga de pan" className="mb-1 text-xs text-muted">
          <Link href={back.href} className="hover:text-foreground">{back.label}</Link> <span aria-hidden>/</span>
        </nav>
      )}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold">{title}</h1>
          {intro && <p className="mt-1 max-w-3xl text-[13px] text-muted">{intro}</p>}
        </div>
        {actions}
      </div>
      {meta && meta.length > 0 && (
        <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-1.5 border-t border-border pt-3 text-[13px]">
          {meta.map((m) => (
            <div key={m.label} className="flex min-w-0 items-baseline gap-1.5">
              <dt className="text-xs text-muted">{m.label}</dt>
              <dd className="min-w-0 font-medium [overflow-wrap:anywhere]">{m.value}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}

export function Card({ children, className = "", title }: { children: ReactNode; className?: string; title?: string }) {
  return (
    <section className={`card ${className}`}>
      {title && <h2 className="mb-3 text-sm font-semibold">{title}</h2>}
      {children}
    </section>
  );
}

export function KpiTile({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="card">
      <p className="text-xs font-medium text-muted">{label}</p>
      <p className="mt-1 text-xl font-semibold tabular-nums">{value}</p>
      {hint && <p className="help">{hint}</p>}
    </div>
  );
}

const statusStyles: Record<ReviewStatus, string> = {
  incomplete: "bg-border text-muted",
  pending: "bg-warn/15 text-warn",
  approved: "bg-ok/15 text-ok",
  rejected: "bg-danger/15 text-danger",
  suspended: "bg-danger/15 text-danger",
};
/** Estado de revisión de un creador: las mismas etiquetas en todo el admin (#268). */
export const statusLabel: Record<ReviewStatus, string> = reviewStatusLabel;

export function StatusBadge({ status }: { status: ReviewStatus }) {
  return <span className={`badge ${statusStyles[status]}`}>{statusLabel[status]}</span>;
}

export function Empty({ title, text }: { title: string; text?: string }) {
  return (
    <div className="card text-center">
      <p className="font-semibold">{title}</p>
      {text && <p className="mt-1 text-sm text-muted">{text}</p>}
    </div>
  );
}

/** Cifras en una sola franja con separadores (estilo Attio): en lugar de varias tarjetas sueltas. */
export function StatStrip({ items, className = "" }: { items: { label: string; value: string; hint?: string; danger?: boolean }[]; className?: string }) {
  return (
    <dl className={`grid overflow-hidden rounded-[var(--radius-card)] border border-border bg-surface sm:grid-cols-2 lg:grid-flow-col lg:auto-cols-fr lg:grid-cols-none ${className}`}>
      {items.map((it) => (
        <div key={it.label} className="border-b border-border px-4 py-3 last:border-b-0 sm:border-r lg:border-b-0 lg:last:border-r-0">
          <dt className="text-xs font-medium text-muted">{it.label}</dt>
          <dd className={`mt-0.5 text-lg font-semibold tabular-nums ${it.danger ? "text-danger" : ""}`}>{it.value}</dd>
          {it.hint && <dd className="mt-0.5 text-[11px] leading-snug text-muted">{it.hint}</dd>}
        </div>
      ))}
    </dl>
  );
}
