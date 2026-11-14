"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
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
/** Pestaña de la barra inferior de la app: un apartado del menú (con su icono y su contador) y, si hace falta, un nombre corto. */
export interface PanelTab {
  href: string;
  label?: string;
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

const NAV_KEY = "vz-nav-collapsed";
const readNavCollapsed = () => {
  try {
    return localStorage.getItem(NAV_KEY) === "1";
  } catch {
    return false;
  }
};
const subscribeNav = (cb: () => void) => {
  window.addEventListener("vz-nav", cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener("vz-nav", cb);
    window.removeEventListener("storage", cb);
  };
};
const setNavCollapsed = (v: boolean) => {
  try {
    localStorage.setItem(NAV_KEY, v ? "1" : "0");
  } catch {
    /* sin almacenamiento: solo en esta página */
  }
  window.dispatchEvent(new Event("vz-nav"));
};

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
  headerExtra,
  sidebarExtra,
  termsHref = "/legal#terminos",
  tabs,
  autoTheme = false,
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
  /** Controles extra en la cabecera (p. ej. notificaciones) y sobre el menú (p. ej. selector de organización). */
  headerExtra?: React.ReactNode;
  sidebarExtra?: React.ReactNode;
  /** Términos del pie: los de artistas en su panel. */
  termsHref?: string;
  /**
   * Barra de navegación inferior, solo en la app de iOS (el layout la pasa si isAppRequest()): estas pestañas y «Más»,
   * que abre el menú completo. En la web se sigue usando el menú lateral.
   */
  tabs?: PanelTab[];
  /** Tema claro u oscuro según el modo del iPhone (solo en la app; .vz-auto en globals.css). En la web, siempre oscuro. */
  autoTheme?: boolean;
}) {
  const pathname = usePathname();
  const [openAt, setOpenAt] = useState<string | null>(null);
  // El cajón móvil se cierra solo al cambiar de página: guardamos la ruta en la que se abrió.
  const open = openAt === pathname;
  const setOpen = (v: boolean) => setOpenAt(v ? pathname : null);

  const allItems = groups.flatMap((g) => g.items);
  const current = allItems.find((it) => isActive(pathname, it));
  const tabItems = (tabs ?? []).flatMap((t) => {
    const it = allItems.find((x) => x.href === t.href);
    return it ? [{ ...it, label: t.label ?? it.label }] : [];
  });
  const hasTabs = tabItems.length > 0;
  // «Más» se marca cuando la página actual no es ninguna de las pestañas.
  const moreActive = hasTabs && !tabItems.some((it) => isActive(pathname, it));

  // Cajón móvil como diálogo: foco dentro, Escape para cerrar y foco de vuelta al botón (#155).
  const drawerRef = useRef<HTMLElement>(null);
  const openerRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const el = drawerRef.current;
    const focusables = () => Array.from(el?.querySelectorAll<HTMLElement>("a[href], button:not([disabled]), select, input, [tabindex]:not([tabindex='-1'])") ?? []);
    focusables()[0]?.focus();
    const opener = openerRef.current;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpenAt(null);
        return;
      }
      if (e.key !== "Tab") return;
      const f = focusables();
      if (!f.length) return;
      const first = f[0];
      const last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      opener?.focus();
    };
  }, [open]);

  // Menú lateral plegable en escritorio (reunión del 09/11/2026): solo iconos; se recuerda en este navegador.
  const collapsed = useSyncExternalStore(subscribeNav, readNavCollapsed, () => false);
  const navFor = (mini: boolean) => (
    <>
      {sidebarExtra && !mini && <div className="px-3 pt-3">{sidebarExtra}</div>}
      <nav className={`flex-1 space-y-5 overflow-y-auto py-2 ${mini ? "px-2" : "px-3"}`} aria-label="Panel">
        {groups.map((g, gi) => (
          <div key={gi}>
            {g.title && !mini && <p className="px-3 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-dim">{g.title}</p>}
            <ul className="space-y-0.5">
              {g.items.map((it) => {
                const active = isActive(pathname, it);
                return (
                  <li key={it.href}>
                    <Link
                      href={it.href}
                      aria-current={active ? "page" : undefined}
                      title={mini ? it.label : undefined}
                      className={`group relative flex items-center gap-2.5 rounded-lg py-2 text-[13px] font-medium transition ${mini ? "justify-center px-0" : "px-3"} ${active ? "bg-white/[.07] text-white" : "text-subtle hover:bg-white/[.05] hover:text-white"}`}
                    >
                      {active && <span className="absolute inset-y-1.5 left-0 w-[3px] rounded-r bg-brand" />}
                      <Icon name={it.icon} size={17} className={active ? "text-brand" : "text-dim group-hover:text-white/80"} />
                      <span className={mini ? "sr-only" : "flex-1"}>{it.label}</span>
                      {it.badge && (mini ? <span className="absolute right-1.5 top-1 h-2 w-2 rounded-full bg-brand" aria-hidden="true" /> : <span className="rounded-full bg-brand/20 px-1.5 py-0.5 text-[10px] font-semibold text-brand">{it.badge}<span className="sr-only"> pendientes</span></span>)}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
        {sideLinks.length > 0 && !mini && (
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
        <p className="mb-2 px-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-dim">{kicker}</p>
        <div className="flex items-center gap-2.5">
          <Avatar src={user.avatar} name={user.name} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13px] font-semibold text-white">{user.name}</p>
            <p className="truncate text-[11px] text-dim">{roleLabel} · {user.status}</p>
          </div>
          <form action={viewingAs ? viewingAs.exitAction : signOutAction}>
            <button className="rounded-lg p-1.5 text-dim transition hover:bg-white/10 hover:text-white" title={viewingAs ? "Volver al admin" : "Cerrar sesión"} aria-label={viewingAs ? "Volver al admin" : "Cerrar sesión"}>
              <Icon name="logout" size={17} />
            </button>
          </form>
        </div>
      </div>
    </>
  );

  return (
    <div className={`vz-dark ${autoTheme ? "vz-auto" : ""} min-h-screen bg-background text-foreground md:grid ${hasTabs ? "pb-[calc(4.25rem+env(safe-area-inset-bottom))] [--vz-tabbar:calc(4.25rem+env(safe-area-inset-bottom))] md:pb-0 md:[--vz-tabbar:0px]" : ""} ${collapsed ? "md:grid-cols-[72px_minmax(0,1fr)]" : "md:grid-cols-[248px_minmax(0,1fr)]"}`}>
      {viewingAs && (
        <div className="sticky top-0 z-[60] flex min-h-10 items-center justify-center gap-x-3 bg-brand px-4 py-1.5 text-center text-xs font-semibold text-white md:col-span-2 md:h-10 md:overflow-hidden md:py-0">
          {/* En el móvil el texto ocupa dos líneas en vez de cortarse: lo importante es «solo lectura». */}
          <Icon name="user" size={14} className="shrink-0" /> <span className="md:truncate">Modo vista de <strong>{user.name}</strong>: solo lectura, los formularios y botones están bloqueados.</span>
          <form action={viewingAs.exitAction}>
            <button className="rounded-full bg-white/20 px-3 py-1 hover:bg-white/30">Volver al admin</button>
          </form>
        </div>
      )}
      {/* Sidebar escritorio */}
      <aside className={`sticky hidden flex-col border-r border-white/10 bg-[#0c0c0e] md:flex ${viewingAs ? "top-10 h-[calc(100vh-2.5rem)]" : "top-0 h-screen"}`}>
        <div className={`flex h-16 items-center gap-2 border-b border-white/10 ${collapsed ? "justify-center px-2" : "px-4"}`}>
          {!collapsed && <Logo href={homeHref} image={logo} className="text-white" />}
          <button type="button" onClick={() => setNavCollapsed(!collapsed)} className={`rounded-lg p-1.5 text-white/50 transition hover:bg-white/10 hover:text-white ${collapsed ? "" : "ml-auto"}`} aria-label={collapsed ? "Desplegar el menú" : "Plegar el menú"} title={collapsed ? "Desplegar el menú" : "Plegar el menú"}>
            <Icon name="chevron" size={16} className={collapsed ? "-rotate-90" : "rotate-90"} />
          </button>
        </div>
        {navFor(collapsed)}
      </aside>

      {/* Cajón móvil */}
      {open && (
        <div className="fixed inset-0 z-[70] md:hidden">
          <button className="absolute inset-0 bg-black/70" aria-label="Cerrar menú" tabIndex={-1} onClick={() => setOpen(false)} />
          <aside ref={drawerRef} id="vz-panel-drawer" role="dialog" aria-modal="true" aria-label="Menú del panel" className="absolute inset-y-0 left-0 flex w-[280px] flex-col border-r border-white/10 bg-[#0c0c0e] shadow-2xl">
            <div className="flex h-16 items-center justify-between border-b border-white/10 px-4">
              <Logo href={homeHref} image={logo} className="text-white" />
              <button className="rounded-lg p-1.5 text-white/60 hover:bg-white/10" onClick={() => setOpen(false)} aria-label="Cerrar">
                <Icon name="close" />
              </button>
            </div>
            {navFor(false)}
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-col">
        <header className={`sticky ${viewingAs ? "top-10" : "top-0"} z-30 flex h-16 items-center gap-3 border-b border-white/10 bg-[#0c0c0e]/90 px-4 backdrop-blur sm:px-8`}>
          {!hasTabs && (
            <button ref={openerRef} className="rounded-lg p-2.5 text-white/70 hover:bg-white/10 md:hidden" onClick={() => setOpen(true)} aria-label="Abrir menú" aria-expanded={open} aria-controls="vz-panel-drawer">
              <Icon name="menu" />
            </button>
          )}
          <span className="md:hidden"><Logo href={homeHref} image={logo} className="text-white" /></span>
          <p className="hidden text-sm font-semibold text-white/80 md:block">{current?.label ?? "Panel"}</p>
          <div className="ml-auto flex items-center gap-2">
            {headerExtra}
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
        <footer className="px-4 pb-6 text-center text-[11px] text-dim sm:px-8">
          © {new Date().getFullYear()} Ritmya ·{" "}
          <Link href="/legal" className="hover:text-white">Aviso legal</Link> ·{" "}
          <Link href={termsHref} className="hover:text-white">Términos</Link> ·{" "}
          <Link href="/legal#privacidad" className="hover:text-white">Privacidad</Link>
        </footer>
      </div>

      {/* Barra inferior (solo en la app de iOS y en pantallas estrechas) */}
      {hasTabs && (
        <nav aria-label="Navegación principal" className="fixed inset-x-0 bottom-0 z-40 border-t border-white/10 bg-[#0c0c0e]/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden">
          <ul className="mx-auto flex h-[4.25rem] max-w-lg items-stretch">
            {tabItems.map((it) => {
              const active = isActive(pathname, it);
              return (
                <li key={it.href} className="flex-1">
                  <Link href={it.href} aria-current={active ? "page" : undefined} className={`relative flex h-full flex-col items-center justify-center gap-1 text-[10px] font-medium transition ${active ? "text-white" : "text-dim hover:text-white/80"}`}>
                    <span className="relative">
                      <Icon name={it.icon} size={22} className={active ? "text-brand" : ""} />
                      {it.badge && (
                        <span className="absolute -right-2.5 -top-1.5 min-w-4 rounded-full bg-brand px-1 text-center text-[10px] font-bold leading-4 text-white">
                          {Number(it.badge) > 9 ? "9+" : it.badge}
                          <span className="sr-only"> ({it.badge} pendientes)</span>
                        </span>
                      )}
                    </span>
                    <span className="max-w-full truncate px-1">{it.label}</span>
                  </Link>
                </li>
              );
            })}
            <li className="flex-1">
              <button ref={openerRef} type="button" onClick={() => setOpen(true)} aria-expanded={open} aria-controls="vz-panel-drawer" className={`flex h-full w-full flex-col items-center justify-center gap-1 text-[10px] font-medium transition ${moreActive || open ? "text-white" : "text-dim hover:text-white/80"}`}>
                <Icon name="menu" size={22} className={moreActive ? "text-brand" : ""} />
                <span>Más</span>
              </button>
            </li>
          </ul>
        </nav>
      )}
    </div>
  );
}
