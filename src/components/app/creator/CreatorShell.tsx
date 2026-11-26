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
    <span className="flex shrink-0 items-center justify-center rounded-full bg-foreground/[0.07] text-[11px] font-semibold text-foreground/80" style={{ width: size, height: size }}>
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
  // «Más» avisa de lo pendiente en las secciones que no son pestañas (p. ej. Eventos): la suma, o un punto si no es un número.
  const moreBadges = hasTabs ? allItems.filter((it) => it.badge && !tabItems.some((t) => t.href === it.href)).map((it) => it.badge as string) : [];
  const moreCount = moreBadges.reduce((a, b) => a + (Number.isFinite(Number(b)) ? Number(b) : 0), 0);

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
            {g.title && !mini && <p className="px-2 pb-1 text-[11px] font-medium text-muted">{g.title}</p>}
            <ul className="space-y-0.5">
              {g.items.map((it) => {
                const active = isActive(pathname, it);
                return (
                  <li key={it.href}>
                    <Link
                      href={it.href}
                      aria-current={active ? "page" : undefined}
                      title={mini ? it.label : undefined}
                      className={`group relative flex items-center gap-2 rounded-md py-1.5 text-[13px] font-medium transition ${mini ? "justify-center px-0 py-2" : "px-2"} ${active ? "bg-foreground/[0.07] text-foreground" : "text-foreground/70 hover:bg-foreground/[0.04] hover:text-foreground"}`}
                    >
                      <Icon name={it.icon} size={16} className={active ? "text-foreground" : "text-muted group-hover:text-foreground"} />
                      <span className={mini ? "sr-only" : "flex-1"}>{it.label}</span>
                      {it.badge && (mini ? <span className="absolute right-1.5 top-1 h-2 w-2 rounded-full bg-brand" aria-hidden="true" /> : <span className="rounded-md bg-brand-soft px-1.5 text-[11px] font-semibold tabular-nums text-brand-ink">{it.badge}<span className="sr-only"> pendientes</span></span>)}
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
              <a key={l.href} href={l.href} target="_blank" rel="noreferrer" className="group block rounded-md border border-border bg-surface px-3 py-2 transition hover:border-foreground/25">
                <p className="text-[11px] font-medium text-muted">{l.kicker}</p>
                <p className="flex items-center justify-between text-[13px] font-medium text-foreground">
                  {l.label}
                  <Icon name="external" size={14} className="text-muted group-hover:text-foreground" />
                </p>
              </a>
            ))}
          </div>
        )}
      </nav>
      <div className="border-t border-border p-3">
        <p className="mb-2 px-1 text-[11px] font-medium text-muted">{kicker}</p>
        <div className="flex items-center gap-2.5">
          <Avatar src={user.avatar} name={user.name} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13px] font-medium text-foreground">{user.name}</p>
            <p className="truncate text-[11px] text-muted">{roleLabel} · {user.status}</p>
          </div>
          <form action={viewingAs ? viewingAs.exitAction : signOutAction}>
            <button className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-md p-1.5 text-muted transition hover:bg-foreground/5 hover:text-foreground md:min-h-0 md:min-w-0" title={viewingAs ? "Volver al admin" : "Cerrar sesión"} aria-label={viewingAs ? "Volver al admin" : "Cerrar sesión"}>
              <Icon name="logout" size={17} />
            </button>
          </form>
        </div>
      </div>
    </>
  );

  return (
    <div className={`vz-panel ${autoTheme ? "vz-auto" : ""} min-h-screen bg-background text-foreground md:grid ${hasTabs ? "pb-[calc(4.25rem+env(safe-area-inset-bottom))] [--vz-tabbar:calc(4.25rem+env(safe-area-inset-bottom))] md:pb-0 md:[--vz-tabbar:0px]" : ""} ${collapsed ? "md:grid-cols-[60px_minmax(0,1fr)]" : "md:grid-cols-[232px_minmax(0,1fr)]"}`}>
      {viewingAs && (
        <div className="relative z-[60] flex min-h-10 md:sticky md:top-0 items-center justify-center gap-x-3 bg-brand px-4 py-1.5 text-center text-xs font-semibold text-on-brand md:col-span-2 md:h-10 md:overflow-hidden md:py-0">
          {/* En el móvil el texto ocupa dos líneas en vez de cortarse: lo importante es «solo lectura». */}
          <Icon name="user" size={14} className="shrink-0" /> <span className="md:truncate">Modo vista de <strong>{user.name}</strong>: solo lectura, los formularios y botones están bloqueados.</span>
          <form action={viewingAs.exitAction}>
            <button className="rounded-full bg-white/20 px-3 py-1 hover:bg-white/30">Volver al admin</button>
          </form>
        </div>
      )}
      {/* Sidebar escritorio */}
      <aside className={`sticky hidden flex-col border-r border-border bg-surface md:flex ${viewingAs ? "top-10 h-[calc(100vh-2.5rem)]" : "top-0 h-screen"}`}>
        <div className={`flex h-14 items-center gap-2 ${collapsed ? "justify-center px-2" : "px-4"}`}>
          {!collapsed && <Logo href={homeHref} image={logo} />}
          <button type="button" onClick={() => setNavCollapsed(!collapsed)} className={`rounded-md p-1.5 text-muted transition hover:bg-foreground/5 hover:text-foreground ${collapsed ? "" : "ml-auto"}`} aria-label={collapsed ? "Desplegar el menú" : "Plegar el menú"} title={collapsed ? "Desplegar el menú" : "Plegar el menú"}>
            <Icon name="chevron" size={16} className={collapsed ? "-rotate-90" : "rotate-90"} />
          </button>
        </div>
        {navFor(collapsed)}
      </aside>

      {/* Cajón móvil */}
      {open && (
        <div className="fixed inset-0 z-[70] md:hidden">
          <button className="absolute inset-0 bg-background" aria-label="Cerrar menú" tabIndex={-1} onClick={() => setOpen(false)} />
          <aside ref={drawerRef} id="vz-panel-drawer" role="dialog" aria-modal="true" aria-label="Menú del panel" className="absolute inset-y-0 left-0 flex w-[280px] flex-col border-r border-border bg-surface shadow-xl">
            <div className="flex h-14 items-center justify-between px-4">
              <Logo href={homeHref} image={logo} />
              <button className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-md p-1.5 text-muted hover:bg-foreground/5" onClick={() => setOpen(false)} aria-label="Cerrar">
                <Icon name="close" />
              </button>
            </div>
            {navFor(false)}
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-col">
        <header className={`sticky ${viewingAs ? "top-0 md:top-10" : "top-0"} z-30 flex h-14 items-center gap-3 border-b border-border bg-surface/90 px-4 backdrop-blur sm:px-8`}>
          {!hasTabs && (
            <button ref={openerRef} className="rounded-md p-2.5 text-muted hover:bg-foreground/5 md:hidden" onClick={() => setOpen(true)} aria-label="Abrir menú" aria-expanded={open} aria-controls="vz-panel-drawer">
              <Icon name="menu" />
            </button>
          )}
          <span className="md:hidden"><Logo href={homeHref} image={logo} /></span>
          <p className="hidden text-[13px] font-medium text-foreground md:block">{current?.label ?? "Panel"}</p>
          <div className="ml-auto flex items-center gap-2">
            {headerExtra}
            {helpHref && (
              <Link href={helpHref} className="hidden items-center gap-1.5 rounded-md border border-border bg-surface px-2.5 py-1 text-xs font-medium text-foreground/80 shadow-[0_1px_1px_rgba(16,17,20,0.05)] transition hover:bg-background hover:text-foreground sm:inline-flex">
                <Icon name="help" size={14} /> Ayuda
              </Link>
            )}
            <Link href={accountHref} aria-label="Mi cuenta" className="inline-flex min-h-10 min-w-10 items-center justify-center">
              <Avatar src={user.avatar} name={user.name} size={30} />
            </Link>
          </div>
        </header>
        <main className="flex-1 px-4 py-6 sm:px-8 sm:py-7">
          <div className="mx-auto w-full max-w-6xl">{children}</div>
        </main>
        <footer className="px-4 pb-6 text-center text-[11px] text-muted sm:px-8">
          © {new Date().getFullYear()} Ritmya ·{" "}
          <Link href="/legal" className="hover:text-foreground">Aviso legal</Link> ·{" "}
          <Link href={termsHref} className="hover:text-foreground">Términos</Link> ·{" "}
          <Link href="/legal#privacidad" className="hover:text-foreground">Privacidad</Link>
        </footer>
      </div>

      {/* Barra inferior (solo en la app de iOS y en pantallas estrechas) */}
      {hasTabs && (
        <nav aria-label="Navegación principal" className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-surface/90 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden">
          <ul className="mx-auto flex h-[4.25rem] max-w-lg items-stretch">
            {tabItems.map((it) => {
              const active = isActive(pathname, it);
              return (
                <li key={it.href} className="flex-1">
                  <Link href={it.href} aria-current={active ? "page" : undefined} className={`relative flex h-full flex-col items-center justify-center gap-1 text-[10px] font-medium transition ${active ? "text-foreground" : "text-dim hover:text-foreground/80"}`}>
                    <span className="relative">
                      <Icon name={it.icon} size={22} className={active ? "text-brand" : ""} />
                      {it.badge && (
                        <span className="absolute -right-2.5 -top-1.5 min-w-4 rounded-full bg-brand px-1 text-center text-[10px] font-bold leading-4 text-on-brand">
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
              <button ref={openerRef} type="button" onClick={() => setOpen(true)} aria-expanded={open} aria-controls="vz-panel-drawer" className={`flex h-full w-full flex-col items-center justify-center gap-1 text-[10px] font-medium transition ${moreActive || open ? "text-foreground" : "text-dim hover:text-foreground/80"}`}>
                <span className="relative">
                  <Icon name="menu" size={22} className={moreActive ? "text-brand" : ""} />
                  {moreBadges.length > 0 && (moreCount > 0 ? (
                    <span className="absolute -right-2.5 -top-1.5 min-w-4 rounded-full bg-brand px-1 text-center text-[10px] font-bold leading-4 text-on-brand">
                      {moreCount > 9 ? "9+" : moreCount}
                      <span className="sr-only"> ({moreCount} pendientes en otras secciones)</span>
                    </span>
                  ) : (
                    <span className="absolute -right-1 -top-0.5 h-2 w-2 rounded-full bg-brand"><span className="sr-only">Hay pendientes en otras secciones</span></span>
                  ))}
                </span>
                <span>Más</span>
              </button>
            </li>
          </ul>
        </nav>
      )}
    </div>
  );
}
