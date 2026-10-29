"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

export interface NavItem {
  href: string;
  label: string;
  badge?: number;
}

export function NavLinks({ items }: { items: NavItem[] }) {
  const pathname = usePathname();
  return (
    <nav className="flex gap-1 overflow-x-auto px-2 pb-2 md:flex-col md:px-3 md:pb-0" aria-label="Panel">
      {items.map((it) => {
        const active = pathname === it.href || (it.href !== "/app/creador" && it.href !== "/app/artista" && it.href !== "/app/admin" && pathname.startsWith(it.href));
        return (
          <Link
            key={it.href}
            href={it.href}
            className={`flex shrink-0 items-center justify-between rounded-lg px-3 py-2 text-sm font-medium transition ${active ? "bg-brand-soft text-brand" : "text-foreground/80 hover:bg-foreground/5"}`}
          >
            {it.label}
            {it.badge ? <span className="ml-2 rounded-full bg-brand px-1.5 text-[10px] font-semibold text-white">{it.badge}</span> : null}
          </Link>
        );
      })}
    </nav>
  );
}
