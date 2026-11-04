import Link from "next/link";
import type { ReactNode } from "react";
import { Icon, type IconName } from "@/components/app/icons";

/** Cabecera de cada sección: icono grande, "TÍTULO DESTACADO" y subtítulo. */
export function Banner({ icon, title, highlight, subtitle, action }: { icon: IconName; title: string; highlight?: string; subtitle?: string; action?: ReactNode }) {
  return (
    <div className="vz-banner mb-7 flex flex-col gap-5 px-5 py-6 sm:flex-row sm:items-center sm:px-7">
      <div className="vz-banner-icon shrink-0">
        <Icon name={icon} size={34} strokeWidth={2} />
      </div>
      <div className="relative min-w-0 flex-1">
        <h1 className="font-display text-2xl font-extrabold uppercase leading-none tracking-tight sm:text-[28px]">
          {title} {highlight && <span className="text-brand">{highlight}</span>}
        </h1>
        {subtitle && <p className="mt-1.5 text-sm text-subtle">{subtitle}</p>}
      </div>
      {action && <div className="relative shrink-0">{action}</div>}
    </div>
  );
}

export function SectionTitle({ icon, children, aside }: { icon?: IconName; children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="mb-3 flex items-center gap-2">
      {icon && <Icon name={icon} size={16} className="text-brand" />}
      <h2 className="text-sm font-bold uppercase tracking-wide text-white/90">{children}</h2>
      {aside && <div className="ml-auto text-xs text-subtle">{aside}</div>}
    </div>
  );
}

export function Panel({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <section className={`rounded-2xl border border-white/10 bg-surface p-5 sm:p-6 ${className}`}>{children}</section>;
}

export function Tile({ label, value, hint, icon, tone }: { label: string; value: ReactNode; hint?: ReactNode; icon?: IconName; tone?: "brand" | "ok" | "warn" | "danger" }) {
  const color = tone === "ok" ? "text-ok" : tone === "warn" ? "text-warn" : tone === "brand" ? "text-brand" : tone === "danger" ? "text-danger" : "text-white";
  return (
    <div className="vz-tile">
      <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-dim">
        {icon && <Icon name={icon} size={13} />} {label}
      </p>
      <p className={`font-display mt-1 text-2xl font-extrabold ${color}`}>{value}</p>
      {hint && <p className="mt-1 text-xs text-dim">{hint}</p>}
    </div>
  );
}

export function EmptyState({ icon = "sparkles", title, text, action }: { icon?: IconName; title: string; text?: string; action?: ReactNode }) {
  return (
    <div className="rounded-2xl border border-dashed border-white/15 px-6 py-12 text-center">
      <span className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-white/5 text-subtle">
        <Icon name={icon} size={22} />
      </span>
      <p className="font-semibold">{title}</p>
      {text && <p className="mx-auto mt-1 max-w-md text-sm text-subtle">{text}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Notice({ tone = "info", title, children, action }: { tone?: "info" | "ok" | "warn" | "danger"; title?: string; children?: ReactNode; action?: ReactNode }) {
  const map: Record<string, [string, string, IconName]> = {
    info: ["border-brand/30 bg-brand/10", "text-brand", "sparkles"],
    ok: ["border-ok/30 bg-ok/10", "text-ok", "check"],
    warn: ["border-warn/30 bg-warn/10", "text-warn", "clock"],
    danger: ["border-danger/40 bg-danger/10", "text-danger", "alert"],
  };
  const m = map[tone];
  return (
    <div className={`flex flex-col gap-3 rounded-xl border px-4 py-3 text-sm sm:flex-row sm:items-center ${m[0]}`}>
      <Icon name={m[2]} size={18} className={`shrink-0 ${m[1]}`} />
      <div className="flex-1">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className="text-white/70">{children}</div>}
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
          <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-bold ${s.tone === "ok" ? "bg-ok/15 text-ok" : "bg-brand/15 text-brand"}`}>{s.n}</span>
          <p className="mt-2 text-sm font-semibold">{s.title}</p>
          <p className="mt-1 text-xs text-subtle">{s.text}</p>
        </div>
      ))}
    </div>
  );
}

export function LinkRow({ href, icon, title, text }: { href: string; icon: IconName; title: string; text: string }) {
  return (
    <Link href={href} className="group flex items-center gap-3 rounded-xl border border-white/10 px-4 py-3 transition hover:border-brand/50 hover:bg-white/[.03]">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand/15 text-brand">
        <Icon name={icon} size={18} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold">{title}</span>
        <span className="block truncate text-xs text-subtle">{text}</span>
      </span>
      <Icon name="arrow" size={16} className="text-dim transition group-hover:translate-x-0.5 group-hover:text-white" />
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
  const tone = status === "approved" ? "bg-ok/15 text-ok" : status === "pending" ? "bg-warn/15 text-warn" : status === "incomplete" ? "bg-white/10 text-white/70" : "bg-danger/15 text-danger";
  return <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold ${tone}`}>{statusText[status] ?? status}</span>;
}
