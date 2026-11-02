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
    <div className="min-h-screen md:grid md:grid-cols-[240px_1fr]">
      <aside className="border-b border-border bg-surface md:sticky md:top-0 md:flex md:h-screen md:flex-col md:border-b-0 md:border-r">
        <div className="flex h-16 items-center justify-between px-4">
          <Logo href="/app" />
          <span className="badge bg-brand-soft text-brand">{title}</span>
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
      <main className="px-4 py-6 sm:px-8 sm:py-8">{children}</main>
    </div>
  );
}
