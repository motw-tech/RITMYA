import Link from "next/link";
import type { ReactNode } from "react";
import { Icon, type IconName } from "@/components/app/icons";

/**
 * Cabecera de cada sección (estilo Attio desde el 10/11/2026): icono pequeño, título en minúscula y subtítulo gris.
 * `title` + `highlight` se leen seguidos («Mis» + «campañas»); el destacado ya no va en color.
 */
export function Banner({ icon, title, highlight, subtitle, action }: { icon: IconName; title: string; highlight?: string; subtitle?: string; action?: ReactNode }) {
  const text = highlight ? `${title} ${highlight}` : title;
  return (
    <div className="vz-head mb-6 flex flex-col gap-3 border-b border-border pb-5 sm:flex-row sm:items-center">
      <span className="vz-head-icon flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border bg-surface text-foreground/80 shadow-[0_1px_2px_rgba(16,17,20,0.05)]">
        <Icon name={icon} size={18} />
      </span>
      <div className="min-w-0 flex-1">
        <h1 className="vz-head-title text-xl font-semibold leading-tight">{text.charAt(0).toUpperCase() + text.slice(1)}</h1>
        {subtitle && <p className="mt-0.5 text-[13px] text-muted">{subtitle}</p>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

export function SectionTitle({ icon, children, aside }: { icon?: IconName; children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="mb-3 flex items-center gap-2">
      {icon && <Icon name={icon} size={15} className="text-muted" />}
      <h2 className="text-sm font-semibold text-foreground">{children}</h2>
      {aside && <div className="ml-auto text-xs text-muted">{aside}</div>}
    </div>
  );
}

export function Panel({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <section className={`rounded-[var(--radius-card)] border border-border bg-surface p-5 shadow-[0_1px_2px_rgba(16,17,20,0.04)] ${className}`}>{children}</section>;
}

export function Tile({ label, value, hint, icon, tone }: { label: string; value: ReactNode; hint?: ReactNode; icon?: IconName; tone?: "brand" | "ok" | "warn" | "danger" }) {
  const color = tone === "ok" ? "text-ok" : tone === "warn" ? "text-warn" : tone === "brand" ? "text-brand-ink" : tone === "danger" ? "text-danger" : "text-foreground";
  return (
    <div className="vz-tile">
      <p className="flex items-center gap-1.5 text-xs font-medium text-muted">
        {icon && <Icon name={icon} size={13} />} {label}
      </p>
      <p className={`mt-1 text-xl font-semibold tabular-nums ${color}`}>{value}</p>
      {hint && <p className="mt-0.5 text-[11px] leading-snug text-muted">{hint}</p>}
    </div>
  );
}

export function EmptyState({ icon = "sparkles", title, text, action }: { icon?: IconName; title: string; text?: string; action?: ReactNode }) {
  return (
    <div className="rounded-[var(--radius-card)] border border-dashed border-border bg-surface px-6 py-10 text-center">
      <span className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-lg border border-border text-muted">
        <Icon name={icon} size={18} />
      </span>
      <p className="text-sm font-semibold">{title}</p>
      {text && <p className="mx-auto mt-1 max-w-md text-[13px] text-muted">{text}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Notice({ tone = "info", title, children, action }: { tone?: "info" | "ok" | "warn" | "danger"; title?: string; children?: ReactNode; action?: ReactNode }) {
  const map: Record<string, [string, string, IconName]> = {
    info: ["border-border bg-surface", "text-brand-ink", "sparkles"],
    ok: ["border-ok/25 bg-ok/[.06]", "text-ok", "check"],
    warn: ["border-warn/25 bg-warn/[.06]", "text-warn", "clock"],
    danger: ["border-danger/25 bg-danger/[.06]", "text-danger", "alert"],
  };
  const m = map[tone];
  return (
    <div className={`flex flex-col gap-3 rounded-[var(--radius-card)] border px-4 py-3 text-[13px] sm:flex-row sm:items-center ${m[0]}`}>
      <Icon name={m[2]} size={16} className={`shrink-0 ${m[1]}`} />
      <div className="flex-1">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className="text-muted">{children}</div>}
      </div>
      {action}
    </div>
  );
}

export function StepCards({ steps, cols = 4 }: { steps: { n: string; title: string; text: string; tone?: "brand" | "ok" }[]; cols?: 2 | 4 }) {
  return (
    <div className={`grid gap-3 sm:grid-cols-2 ${cols === 4 ? "lg:grid-cols-4" : ""}`}>
      {steps.map((s) => (
        <div key={s.title} className="vz-tile">
          <span className={`inline-flex rounded-md px-1.5 py-0.5 text-[11px] font-semibold ${s.tone === "ok" ? "bg-ok/15 text-ok" : "bg-foreground/[0.07] text-foreground/80"}`}>{s.n}</span>
          <p className="mt-2 text-sm font-semibold">{s.title}</p>
          <p className="mt-1 text-xs text-muted">{s.text}</p>
        </div>
      ))}
    </div>
  );
}

export function LinkRow({ href, icon, title, text }: { href: string; icon: IconName; title: string; text: string }) {
  return (
    <Link href={href} className="group flex items-center gap-3 rounded-[var(--radius-card)] border border-border bg-surface px-4 py-3 transition hover:border-foreground/20 hover:bg-background">
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-border text-foreground/70">
        <Icon name={icon} size={16} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[13px] font-medium">{title}</span>
        <span className="block truncate text-xs text-muted">{text}</span>
      </span>
      <Icon name="arrow" size={16} className="text-muted transition group-hover:translate-x-0.5 group-hover:text-foreground" />
    </Link>
  );
}

export const statusText: Record<string, string> = {
  incomplete: "Perfil incompleto",
  pending: "En revisión",
  approved: "Aprobado",
  rejected: "Con cambios pendientes",
  /** Rechazo definitivo (review_status = rejected con rejected_final): se pasa como estado aparte. */
  rejected_final: "No aprobado",
  suspended: "Suspendido",
};

export function StatusPill({ status }: { status: string }) {
  const tone = status === "approved" ? "bg-ok/15 text-ok" : status === "pending" ? "bg-warn/15 text-warn" : status === "incomplete" ? "bg-foreground/[0.07] text-muted" : "bg-danger/15 text-danger";
  return <span className={`inline-flex items-center rounded-md px-1.5 py-0.5 text-[11px] font-medium ${tone}`}>{statusText[status] ?? status}</span>;
}

/**
 * Título de una página del panel con el sistema Papel (web y app, rediseño del 26/11/2026). En la web es la cabecera a
 * todo el ancho con su raya y el subtítulo; en la app, el título grande del diseño (el subtítulo solo si `subtitleInApp`).
 */
export function PageTitle({ title, subtitle, subtitleInApp = false, action }: { title: ReactNode; subtitle?: ReactNode; subtitleInApp?: boolean; action?: ReactNode }) {
  return (
    <div className="vz-head vz-page-title flex items-center gap-3">
      <div className="min-w-0 flex-1">
        <h1 className="vz-head-title font-extrabold leading-tight tracking-tight">{title}</h1>
        {subtitle && <p className={`mt-1 text-[14px] text-muted ${subtitleInApp ? "" : "vz-web-only"}`}>{subtitle}</p>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}
