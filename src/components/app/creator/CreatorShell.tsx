"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Logo, type LogoImage } from "@/components/Logo";
import { Icon, type IconName } from "@/components/app/icons";

export interface PanelNavItem {
  href: string;
  label: string;
  icon: IconName;
  exact?: boolean;
  badge?: string;
}
export interface PanelNavGroup {
  title?: string;
  items: PanelNavItem[];
}
export interface SideLink {
  kicker: string;
  label: string;
  href: string;
}

const isActive = (pathname: string, it: PanelNavItem) => (it.exact ? pathname === it.href : pathname === it.href || pathname.startsWith(it.href + "/"));

function Avatar({ src, name, size = 36 }: { src?: string | null; name: string; size?: number }) {
  const initials = name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" width={size} height={size} className="shrink-0 rounded-full object-cover" style={{ width: size, height: size }} />
  ) : (
    <span className="flex shrink-0 items-center justify-center rounded-full bg-brand/20 text-xs font-bold text-brand" style={{ width: size, height: size }}>
      {initials || "V"}
    </span>
  );
}

export function CreatorShell({
  groups,
  user,
  logo,
  sideLinks,
  signOutAction,
  children,
  kicker = "Panel de creador",
  roleLabel = "Creador",
  helpHref = "/app/creador/ayuda",
  accountHref = "/app/creador/cuenta",
  homeHref = "/app/creador",
  viewingAs,
}: {
  groups: PanelNavGroup[];
  user: { name: string; email: string; avatar?: string | null; status: string };
  logo?: LogoImage;
  sideLinks: SideLink[];
  signOutAction: () => Promise<void>;
  children: React.ReactNode;
  kicker?: string;
  roleLabel?: string;
  helpHref?: string | null;
  accountHref?: string;
  homeHref?: string;
  /** Admin viendo el panel de otro usuario: barra superior y botón para salir. */
  viewingAs?: { adminEmail: string; exitAction: () => Promise<void> };
}) {
  const pathname = usePathname();
  const [openAt, setOpenAt] = useState<string | null>(null);
  // El cajón móvil se cierra solo al cambiar de página: guardamos la ruta en la que se abrió.
  const open = openAt === pathname;
  const setOpen = (v: boolean) => setOpenAt(v ? pathname : null);

  const current = groups.flatMap((g) => g.items).find((it) => isActive(pathname, it));

  const nav = (
    <>
      <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-2" aria-label="Panel">
        {groups.map((g, gi) => (
          <div key={gi}>
            {g.title && <p className="px-3 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-white/35">{g.title}</p>}
            <ul className="space-y-0.5">
              {g.items.map((it) => {
                const active = isActive(pathname, it);
                return (
                  <li key={it.href}>
                    <Link
                      href={it.href}
                      className={`group relative flex items-center gap-2.5 rounded-lg px-3 py-2 text-[13px] font-medium transition ${active ? "bg-white/[.07] text-white" : "text-white/60 hover:bg-white/[.05] hover:text-white"}`}
                    >
                      {active && <span className="absolute inset-y-1.5 left-0 w-[3px] rounded-r bg-brand" />}
                      <Icon name={it.icon} size={17} className={active ? "text-brand" : "text-white/45 group-hover:text-white/80"} />
                      <span className="flex-1">{it.label}</span>
                      {it.badge && <span className="rounded-full bg-brand/20 px-1.5 py-0.5 text-[10px] font-semibold text-brand">{it.badge}</span>}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
        {sideLinks.length > 0 && (
          <div className="space-y-2 pt-1">
            {sideLinks.map((l) => (
              <a key={l.href} href={l.href} target="_blank" rel="noreferrer" className="group block rounded-xl border border-white/10 bg-gradient-to-br from-white/[.06] to-transparent px-3 py-2.5 transition hover:border-brand/50">
                <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-brand">{l.kicker}</p>
                <p className="flex items-center justify-between text-[13px] font-semibold text-white">
                  {l.label}
                  <Icon name="external" size={14} className="text-white/40 group-hover:text-white" />
                </p>
              </a>
            ))}
          </div>
        )}
      </nav>
      <div className="border-t border-white/10 p-3">
        <p className="mb-2 px-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-white/30">{kicker}</p>
        <div className="flex items-center gap-2.5">
          <Avatar src={user.avatar} name={user.name} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13px] font-semibold text-white">{user.name}</p>
            <p className="truncate text-[11px] text-white/45">{roleLabel} · {user.status}</p>
          </div>
          <form action={viewingAs ? viewingAs.exitAction : signOutAction}>
            <button className="rounded-lg p-1.5 text-white/45 transition hover:bg-white/10 hover:text-white" title={viewingAs ? "Volver al admin" : "Cerrar sesión"} aria-label={viewingAs ? "Volver al admin" : "Cerrar sesión"}>
              <Icon name="logout" size={17} />
            </button>
          </form>
        </div>
      </div>
    </>
  );

  return (
    <div className="vz-dark min-h-screen bg-background text-foreground md:grid md:grid-cols-[248px_1fr]">
      {viewingAs && (
        <div className="sticky top-0 z-[60] flex h-10 items-center justify-center gap-x-3 overflow-hidden bg-brand px-4 text-center text-xs font-semibold text-white md:col-span-2">
          <Icon name="user" size={14} /> <span className="truncate">Modo vista: estás viendo el panel como <strong>{user.name}</strong> (solo lectura).</span>
          <form action={viewingAs.exitAction}>
            <button className="rounded-full bg-white/20 px-3 py-1 hover:bg-white/30">Volver al admin</button>
          </form>
        </div>
      )}
      {/* Sidebar escritorio */}
      <aside className={`sticky hidden flex-col border-r border-white/10 bg-[#0c0c0e] md:flex ${viewingAs ? "top-10 h-[calc(100vh-2.5rem)]" : "top-0 h-screen"}`}>
        <div className="flex h-16 items-center gap-2 border-b border-white/10 px-4">
          <Logo href={homeHref} image={logo} className="text-white" />
        </div>
        {nav}
      </aside>

      {/* Cajón móvil */}
      {open && (
        <div className="fixed inset-0 z-50 md:hidden">
          <button className="absolute inset-0 bg-black/70" aria-label="Cerrar menú" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 flex w-[280px] flex-col border-r border-white/10 bg-[#0c0c0e] shadow-2xl">
            <div className="flex h-16 items-center justify-between border-b border-white/10 px-4">
              <Logo href={homeHref} image={logo} className="text-white" />
              <button className="rounded-lg p-1.5 text-white/60 hover:bg-white/10" onClick={() => setOpen(false)} aria-label="Cerrar">
                <Icon name="close" />
              </button>
            </div>
            {nav}
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-white/10 bg-[#0c0c0e]/90 px-4 backdrop-blur sm:px-6">
          <button className="rounded-lg p-1.5 text-white/70 hover:bg-white/10 md:hidden" onClick={() => setOpen(true)} aria-label="Abrir menú">
            <Icon name="menu" />
          </button>
          <span className="md:hidden"><Logo href={homeHref} image={logo} className="text-white" /></span>
          <p className="hidden text-sm font-semibold text-white/80 md:block">{current?.label ?? "Panel"}</p>
          <div className="ml-auto flex items-center gap-2">
            {helpHref && (
              <Link href={helpHref} className="hidden items-center gap-1.5 rounded-full border border-white/10 px-3 py-1.5 text-xs font-medium text-white/70 transition hover:border-white/30 hover:text-white sm:inline-flex">
                <Icon name="help" size={14} /> Ayuda
              </Link>
            )}
            <Link href={accountHref} aria-label="Mi cuenta">
              <Avatar src={user.avatar} name={user.name} size={30} />
            </Link>
          </div>
        </header>
        <main className="flex-1 px-4 py-6 sm:px-8 sm:py-8">
          <div className="mx-auto w-full max-w-6xl">{children}</div>
        </main>
        <footer className="px-4 pb-6 text-center text-[11px] text-white/30 sm:px-8">
          © {new Date().getFullYear()} Viralizamos ·{" "}
          <Link href="/legal" className="hover:text-white/60">Aviso legal</Link> ·{" "}
          <Link href="/legal#terminos" className="hover:text-white/60">Términos</Link> ·{" "}
          <Link href="/legal#privacidad" className="hover:text-white/60">Privacidad</Link>
        </footer>
      </div>
    </div>
  );
}
