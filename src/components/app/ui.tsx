import type { ReactNode } from "react";
import type { ReviewStatus } from "@/lib/database.types";
import { reviewStatusLabel } from "@/lib/admin-labels";

export function PageTitle({ title, intro, actions }: { title: string; intro?: string; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-2xl font-bold sm:text-3xl">{title}</h1>
        {intro && <p className="mt-1 text-sm text-muted">{intro}</p>}
      </div>
      {actions}
    </div>
  );
}

export function Card({ children, className = "", title }: { children: ReactNode; className?: string; title?: string }) {
  return (
    <section className={`card ${className}`}>
      {title && <h2 className="mb-3 text-base font-semibold">{title}</h2>}
      {children}
    </section>
  );
}

export function KpiTile({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="card">
      <p className="text-xs font-medium uppercase tracking-wide text-muted">{label}</p>
      <p className="font-display mt-1 text-2xl font-bold">{value}</p>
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
