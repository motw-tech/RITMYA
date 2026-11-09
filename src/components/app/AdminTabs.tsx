"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

export interface AdminTab {
  href: string;
  label: string;
  badge?: number | "error";
}

/**
 * Pestañas de un apartado del admin (Bandeja, Creadores, Dinero, Ajustes). Solo salen en las páginas que son pestañas,
 * no en las fichas que cuelgan de ellas (p. ej. /creadores/[id]), para que la ficha tenga su propia cabecera.
 */
export function AdminTabs({ sets }: { sets: AdminTab[][] }) {
  const pathname = usePathname();
  const set = sets.find((tabs) => tabs.some((t) => t.href === pathname));
  if (!set) return null;
  return (
    <nav aria-label="Secciones" className="-mt-1 mb-5 flex gap-1 overflow-x-auto border-b border-border">
      {set.map((t) => {
        const active = t.href === pathname;
        return (
          <Link
            key={t.href}
            href={t.href}
            aria-current={active ? "page" : undefined}
            className={`-mb-px flex shrink-0 items-center gap-1.5 border-b-2 px-2.5 py-2 text-[13px] font-medium transition ${active ? "border-foreground text-foreground" : "border-transparent text-muted hover:text-foreground"}`}
          >
            {t.label}
            {t.badge === "error" ? (
              <span className="rounded bg-danger px-1 text-[11px] text-white" title="No se ha podido contar">!</span>
            ) : t.badge ? (
              <span className="rounded bg-foreground/[0.07] px-1 text-[11px] tabular-nums text-muted">{t.badge}</span>
            ) : null}
          </Link>
        );
      })}
    </nav>
  );
}
