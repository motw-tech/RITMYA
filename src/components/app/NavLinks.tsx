"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

export interface NavItem {
  href: string;
  label: string;
  /** Pendientes del apartado; "error" = no se pudo contar (se enseña «!», nunca un 0 engañoso). */
  badge?: number | "error";
  /** Coincidencia exacta (para "Inicio"/"Resumen"), si no, por prefijo. */
  exact?: boolean;
}

export interface NavGroup {
  title: string;
  items: NavItem[];
}

function isActive(pathname: string, it: NavItem) {
  return it.exact ? pathname === it.href : pathname === it.href || pathname.startsWith(it.href + "/");
}

export function NavLinks({ items, groups }: { items?: NavItem[]; groups?: NavGroup[] }) {
  const pathname = usePathname();
  const render = (list: NavItem[]) =>
    list.map((it) => {
      const active = isActive(pathname, it);
      return (
        <Link
          key={it.href}
          href={it.href}
          aria-current={active ? "page" : undefined}
          className={`flex shrink-0 items-center justify-between rounded-lg px-3 py-2 text-sm font-medium transition ${active ? "bg-brand-soft text-brand" : "text-foreground/80 hover:bg-foreground/5"}`}
        >
          {it.label}
          {it.badge === "error" ? (
            <span className="ml-2 rounded-full bg-danger px-1.5 text-[10px] font-semibold text-white" title="No se ha podido contar">
              !<span className="sr-only"> (no se ha podido contar lo pendiente)</span>
            </span>
          ) : it.badge ? (
            <span className="ml-2 rounded-full bg-brand px-1.5 text-[10px] font-semibold text-white">
              {it.badge}
              <span className="sr-only"> pendientes</span>
            </span>
          ) : null}
        </Link>
      );
    });

  if (groups) {
    return (
      <nav className="flex gap-4 overflow-x-auto px-2 pb-2 md:flex-col md:gap-5 md:px-3 md:pb-0" aria-label="Panel">
        {groups.map((g) => (
          <div key={g.title} className="flex gap-1 md:flex-col">
            <p className="hidden px-3 pb-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-muted md:block">{g.title}</p>
            <span className="self-center pr-1 text-[11px] font-semibold uppercase tracking-wide text-muted md:hidden">{g.title}</span>
            {render(g.items)}
          </div>
        ))}
      </nav>
    );
  }
  return (
    <nav className="flex gap-1 overflow-x-auto px-2 pb-2 md:flex-col md:px-3 md:pb-0" aria-label="Panel">
      {render(items ?? [])}
    </nav>
  );
}
