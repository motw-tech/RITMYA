import Link from "next/link";
import { Logo } from "@/components/Logo";
import { signOut } from "@/app/(auth)/actions";
import { NavLinks, type NavGroup, type NavItem } from "./NavLinks";

export interface ShellSwitch {
  label: string;
  href: string;
  active: boolean;
}

export function Shell({ nav, groups, title, email, switcher, children }: { nav?: NavItem[]; groups?: NavGroup[]; title: string; email: string; switcher?: ShellSwitch[]; children: React.ReactNode }) {
  return (
    <div className="min-h-screen md:grid md:grid-cols-[240px_minmax(0,1fr)]">
      <a href="#contenido" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-foreground focus:px-3 focus:py-2 focus:text-sm focus:text-white">
        Saltar al contenido
      </a>
      <aside className="min-w-0 border-b border-border bg-surface md:sticky md:top-0 md:flex md:h-screen md:flex-col md:border-b-0 md:border-r">
        <div className="flex h-16 items-center justify-between gap-2 px-4">
          <Logo href="/app/admin" />
          <div className="flex items-center gap-2">
            <span className="badge bg-brand-soft text-brand">{title}</span>
            {/* En móvil el pie de la barra no se ve: el cierre de sesión va aquí (#185). */}
            <form action={signOut} className="md:hidden">
              <button className="rounded-lg px-2 py-1 text-xs font-medium text-muted hover:bg-foreground/5 hover:text-foreground" title={email} aria-label={`Cerrar sesión (${email})`}>
                Salir
              </button>
            </form>
          </div>
        </div>
        {switcher && (
          <div className="mx-3 mb-3 grid grid-cols-2 rounded-lg border border-border bg-background p-1 text-xs font-semibold">
            {switcher.map((s) => (
              <Link key={s.href} href={s.href} className={`rounded-md px-2 py-1.5 text-center transition ${s.active ? "bg-foreground text-white shadow" : "text-muted hover:text-foreground"}`}>
                {s.label}
              </Link>
            ))}
          </div>
        )}
        <div className="md:flex-1 md:overflow-y-auto">
          <NavLinks items={nav} groups={groups} />
        </div>
        <div className="hidden px-4 py-4 text-xs text-muted md:block">
          <p className="truncate">{email}</p>
          <form action={signOut} className="mt-2">
            <button className="hover:text-foreground hover:underline">Cerrar sesión</button>
          </form>
        </div>
      </aside>
      <main id="contenido" tabIndex={-1} className="min-w-0 px-4 py-6 outline-none sm:px-8 sm:py-8">{children}</main>
    </div>
  );
}
