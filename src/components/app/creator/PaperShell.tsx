"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Logo, type LogoImage } from "@/components/Logo";
import { Icon, type IconName } from "@/components/app/icons";

export interface PaperNavItem {
  href: string;
  label: string;
  icon: IconName;
  exact?: boolean;
  /** Algo por hacer en ese apartado: un punto naranja (el número, solo para lectores de pantalla). */
  badge?: string;
  /** Otras rutas que marcan este apartado como activo (p. ej. /videos dentro de Mis campañas). */
  also?: string[];
  /** Enlace a otra web (la comunidad de WhatsApp…): se abre en otra pestaña. */
  external?: boolean;
}
export interface PaperNavGroup {
  title?: string;
  items: PaperNavItem[];
}

const under = (pathname: string, href: string) => pathname === href || pathname.startsWith(href + "/");
const isActive = (pathname: string, it: PaperNavItem) => (it.exact ? pathname === it.href : under(pathname, it.href) || (it.also ?? []).some((h) => under(pathname, h)));

function Avatar({ src, name, size = 34 }: { src?: string | null; name: string; size?: number }) {
  const initials = name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" width={size} height={size} className="shrink-0 rounded-full object-cover" style={{ width: size, height: size }} />
  ) : (
    <span className="flex shrink-0 items-center justify-center rounded-full bg-navy text-[12px] font-bold text-cream" style={{ width: size, height: size }} aria-hidden="true">
      {initials || "R"}
    </span>
  );
}

/**
 * Panel web del creador y del artista con el sistema «Papel» de la app (rediseño del 26/11/2026, «web creador.pdf» y
 * «web artista.pdf»): menú lateral blanco con el apartado activo en azul noche, la persona abajo y, arriba a la
 * derecha, la pastilla de la cartera. Sin pie: los enlaces legales y cerrar sesión están en Cuenta. En el móvil, barra
 * superior con el menú en un cajón. Dentro de la app de iOS se usa AppShell.
 */
export function PaperShell({
  groups,
  user,
  logo,
  homeHref,
  wallet,
  primaryAction,
  headerExtra,
  sidebarExtra,
  viewingAs,
  children,
}: {
  groups: PaperNavGroup[];
  /** `sub`: «@usuario» o «Persona · Rol». */
  user: { name: string; sub?: string | null; avatar?: string | null };
  logo?: LogoImage;
  homeHref: string;
  /** Pastilla de la cartera: importe ya formateado («500 €», o «—» si no se ha podido leer). */
  wallet?: { text: string; href: string; label: string };
  /** Botón destacado sobre el menú (el «+ Crear campaña» del artista). */
  primaryAction?: { href: string; label: string; icon: IconName };
  /** Sobre el menú (el selector de organización del artista). */
  sidebarExtra?: React.ReactNode;
  /** Junto a la cartera (p. ej. la campana de Avisos). */
  headerExtra?: React.ReactNode;
  /** Admin viendo el panel de otro usuario: barra superior y botón para salir. */
  viewingAs?: { exitAction: () => Promise<void>; /** Persona que se está viendo (en el artista, el menú enseña la organización). */ name?: string };
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const [openAt, setOpenAt] = useState<string | null>(null);
  // El cajón móvil se cierra solo al cambiar de página: guardamos la ruta en la que se abrió.
  const open = openAt === pathname;

  // Cajón móvil como diálogo: foco dentro, Escape para cerrar y foco de vuelta al botón (#155).
  const drawerRef = useRef<HTMLElement>(null);
  const openerRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const el = drawerRef.current;
    const focusables = () => Array.from(el?.querySelectorAll<HTMLElement>("a[href], button:not([disabled]), [tabindex]:not([tabindex='-1'])") ?? []);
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

  const nav = (
    <>
      {sidebarExtra && <div className="px-4 pb-3">{sidebarExtra}</div>}
      {primaryAction && (
        <div className="px-4 pb-2">
          <Link href={primaryAction.href} className="vz-app-btn vz-app-btn-sm w-full">
            <Icon name={primaryAction.icon} size={18} strokeWidth={2.2} /> {primaryAction.label}
          </Link>
        </div>
      )}
      <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-2" aria-label="Panel">
        {groups.map((g, gi) => (
          <div key={gi}>
            {g.title && <p className="vz-app-kicker vz-app-kicker-muted px-3 pb-2">{g.title}</p>}
            <ul className="space-y-1">
              {g.items.map((it) => {
                const active = !it.external && isActive(pathname, it);
                if (it.external)
                  return (
                    <li key={it.href}>
                      <a href={it.href} target="_blank" rel="noreferrer" className="flex min-h-10 items-center gap-3 rounded-[10px] px-3 text-[15px] font-semibold text-foreground transition hover:bg-foreground/[0.05]">
                        <Icon name={it.icon} size={18} />
                        <span className="flex-1">{it.label}</span>
                        <Icon name="external" size={14} className="text-muted" />
                      </a>
                    </li>
                  );
                return (
                  <li key={it.href}>
                    <Link href={it.href} aria-current={active ? "page" : undefined} className={`flex min-h-10 items-center gap-3 rounded-[10px] px-3 text-[15px] font-semibold transition ${active ? "bg-navy text-cream" : "text-foreground hover:bg-foreground/[0.05]"}`}>
                      <Icon name={it.icon} size={18} />
                      <span className="flex-1">{it.label}</span>
                      {it.badge && (
                        <span className="h-2 w-2 rounded-full bg-brand">
                          <span className="sr-only"> ({it.badge} por hacer)</span>
                        </span>
                      )}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>
      <div className="flex items-center gap-3 border-t border-border px-5 py-4">
        <Avatar src={user.avatar} name={user.name} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] font-bold">{user.name}</p>
          {user.sub && <p className="truncate text-xs text-muted">{user.sub}</p>}
        </div>
      </div>
    </>
  );

  const pill = wallet && (
    <Link href={wallet.href} className="inline-flex h-11 items-center gap-2 rounded-full border border-border bg-surface px-4 text-[15px] font-bold tabular-nums text-foreground transition hover:border-foreground/25" aria-label={`${wallet.label}: ${wallet.text}`}>
      <Icon name="wallet" size={18} /> {wallet.text}
    </Link>
  );

  return (
    <div className="vz-panel vz-paper min-h-screen bg-background text-foreground md:grid md:grid-cols-[232px_minmax(0,1fr)]">
      {viewingAs && (
        <div className="relative z-[60] flex min-h-10 items-center justify-center gap-x-3 bg-brand px-4 py-1.5 text-center text-xs font-semibold text-on-brand md:sticky md:top-0 md:col-span-2">
          <Icon name="user" size={14} className="shrink-0" /> <span>Modo vista de <strong>{viewingAs.name ?? user.name}</strong>: solo lectura, los formularios y botones están bloqueados.</span>
          <form action={viewingAs.exitAction}>
            <button className="rounded-full bg-white/25 px-3 py-1 hover:bg-white/35">Volver al admin</button>
          </form>
        </div>
      )}

      {/* Menú lateral (escritorio) */}
      <aside className={`sticky hidden flex-col border-r border-border bg-surface md:flex ${viewingAs ? "top-10 h-[calc(100vh-2.5rem)]" : "top-0 h-screen"}`}>
        <div className="vz-app-logo flex h-20 items-center px-6">
          <Logo href={homeHref} image={logo} />
        </div>
        {nav}
      </aside>

      {/* Barra superior (móvil) */}
      <header className="sticky top-0 z-30 flex h-16 items-center gap-2 border-b border-border bg-background/90 px-4 backdrop-blur md:hidden">
        <button ref={openerRef} className="vz-app-round" onClick={() => setOpenAt(pathname)} aria-label="Abrir menú" aria-expanded={open} aria-controls="vz-paper-drawer">
          <Icon name="menu" size={20} />
        </button>
        <span className="vz-app-logo ml-1"><Logo href={homeHref} image={logo} /></span>
        <div className="ml-auto flex items-center gap-2">
          {headerExtra}
          {pill}
        </div>
      </header>

      {open && (
        <div className="fixed inset-0 z-[70] md:hidden">
          <button className="vz-sheet-scrim absolute inset-0" aria-label="Cerrar menú" tabIndex={-1} onClick={() => setOpenAt(null)} />
          <aside ref={drawerRef} id="vz-paper-drawer" role="dialog" aria-modal="true" aria-label="Menú del panel" className="absolute inset-y-0 left-0 flex w-[280px] flex-col bg-surface shadow-xl">
            <div className="vz-app-logo flex h-16 items-center justify-between px-5">
              <Logo href={homeHref} image={logo} />
              <button className="vz-app-round" onClick={() => setOpenAt(null)} aria-label="Cerrar">
                <Icon name="close" size={18} />
              </button>
            </div>
            {nav}
          </aside>
        </div>
      )}

      <div className="relative flex min-w-0 flex-col">
        {/* Cartera (y avisos) arriba a la derecha, a la altura del título de cada página. */}
        <div className="absolute right-9 top-[1.4rem] z-20 hidden items-center gap-2 md:flex">
          {headerExtra}
          {pill}
        </div>
        <main className="vz-main flex-1">{children}</main>
      </div>
    </div>
  );
}
