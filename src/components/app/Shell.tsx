import { Logo } from "@/components/Logo";
import { signOut } from "@/app/(auth)/actions";
import { NavLinks, type NavGroup, type NavItem } from "./NavLinks";

export function Shell({ nav, groups, title, email, children }: { nav?: NavItem[]; groups?: NavGroup[]; title: string; email: string; children: React.ReactNode }) {
  return (
    <div className="min-h-screen md:grid md:grid-cols-[240px_1fr]">
      <aside className="border-b border-border bg-surface md:border-b-0 md:border-r">
        <div className="flex h-16 items-center justify-between px-4">
          <Logo href="/app" />
          <span className="badge bg-brand-soft text-brand">{title}</span>
        </div>
        <NavLinks items={nav} groups={groups} />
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
