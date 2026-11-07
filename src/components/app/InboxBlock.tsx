import Link from "next/link";
import type { ReactNode } from "react";

/**
 * Bloque de la bandeja del admin (estilo Attio): cabecera fina con el título, el total y «ver los N», y filas densas
 * debajo. Lo usan la bandeja y los bloques que se pintan dentro de ella (campañas, eventos, tareas programadas).
 */
export function InboxBlock({ title, total, shown, href, children, className = "" }: { title: string; total: number; shown?: number; href?: string; children: ReactNode; className?: string }) {
  return (
    <section className={`overflow-hidden rounded-[var(--radius-card)] border border-border bg-surface ${className}`}>
      <header className="flex items-center justify-between gap-2 border-b border-border bg-background/60 px-4 py-2">
        <h2 className="text-[13px] font-semibold">
          {title} <span className="ml-1 rounded bg-foreground/[0.07] px-1.5 text-[11px] font-medium tabular-nums text-muted">{total}</span>
        </h2>
        {href && shown != null && total > shown && (
          <Link href={href} className="text-xs font-medium text-muted hover:text-foreground">
            Ver los {total} →
          </Link>
        )}
      </header>
      <div className="px-4 py-1 text-[13px] [&>p:first-child]:pt-2">{children}</div>
    </section>
  );
}
