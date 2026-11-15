"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon, type IconName } from "./icons";

export interface NavItem {
  href: string;
  label: string;
  /** Pendientes del apartado; "error" = no se pudo contar (se enseña «!», nunca un 0 engañoso). */
  badge?: number | "error";
  /** Coincidencia exacta (para "Inicio"/"Resumen"), si no, por prefijo. */
  exact?: boolean;
  /** Otras rutas que también marcan el apartado como activo (p. ej. las pestañas de Ajustes). */
  match?: string[];
  icon?: IconName;
}

export interface NavGroup {
  title: string;
  items: NavItem[];
}

const under = (pathname: string, href: string) => pathname === href || pathname.startsWith(href + "/");

function isActive(pathname: string, it: NavItem) {
  if (it.match?.some((m) => under(pathname, m))) return true;
  return it.exact ? pathname === it.href : under(pathname, it.href);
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
          className={`flex shrink-0 items-center gap-2 rounded-md px-2 py-1.5 text-[13px] font-medium transition ${active ? "bg-foreground/[0.07] text-foreground" : "text-foreground/70 hover:bg-foreground/[0.04] hover:text-foreground"}`}
        >
          {it.icon && <Icon name={it.icon} size={16} className={active ? "text-foreground" : "text-muted"} aria-hidden />}
          <span className="flex-1">{it.label}</span>
          {it.badge === "error" ? (
            <span className="ml-2 rounded-md bg-danger px-1.5 text-[11px] font-semibold text-white" title="No se ha podido contar">
              !<span className="sr-only"> (no se ha podido contar lo pendiente)</span>
            </span>
          ) : it.badge ? (
            <span className="ml-2 rounded-md bg-brand-soft px-1.5 text-[11px] font-semibold tabular-nums text-brand-ink">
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
          <div key={g.title} className="flex shrink-0 gap-0.5 md:flex-col">
            <p className="hidden px-2 pb-1 text-[11px] font-medium text-muted md:block">{g.title}</p>
            <span className="self-center pr-1 text-[11px] font-medium text-muted md:hidden">{g.title}</span>
            {render(g.items)}
          </div>
        ))}
      </nav>
    );
  }
  return (
    <nav className="flex gap-0.5 overflow-x-auto px-2 pb-2 md:flex-col md:px-3 md:pb-0" aria-label="Panel">
      {render(items ?? [])}
    </nav>
  );
}
