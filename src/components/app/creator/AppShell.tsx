"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { Logo, type LogoImage } from "@/components/Logo";
import { Icon, type IconName } from "@/components/app/icons";
import { BottomSheet } from "./BottomSheet";

export interface AppMenuItem {
  href: string;
  label: string;
  badge?: string;
}

/** Pestañas de la barra inferior (diseño del 19/11/2026): Campañas, Avisos y Cuenta. */
const TABS: { href: string; label: string; icon: IconName; match: (p: string) => boolean }[] = [
  { href: "/app/creador/campanas", label: "Campañas", icon: "music", match: (p) => /^\/app\/creador\/(campanas|eventos|premios|ranking)(\/|$)/.test(p) },
  { href: "/app/creador/avisos", label: "Avisos", icon: "bell", match: (p) => p.startsWith("/app/creador/avisos") },
  { href: "/app/creador/cuenta", label: "Cuenta", icon: "user", match: (p) => p.startsWith("/app/creador/cuenta") || p.startsWith("/app/creador/referidos") },
];
/** Páginas raíz (con el logo arriba); en el resto, botón de volver. */
const ROOTS = new Set(["/app/creador", ...TABS.map((t) => t.href)]);
/** A dónde vuelve cada página si no hay historial (p. ej. al abrir un aviso push). */
const parentOf = (p: string) => (p.startsWith("/app/creador/campanas/") ? "/app/creador/campanas" : p.startsWith("/app/creador/eventos/") ? "/app/creador/eventos" : p.startsWith("/app/creador/referidos") ? "/app/creador/cuenta" : "/app/creador/campanas");

/**
 * Panel del creador dentro de la app de iOS (diseño «RITMYA · Propuesta app creadores», 19/11/2026): cabecera con el
 * logo (o volver), el saldo, que abre la hoja de cobro, y «+», que abre el menú con el resto de apartados; barra
 * inferior con tres pestañas. En la web se sigue usando CreatorShell.
 */
export function AppShell({
  logo,
  balance,
  wallet,
  menu,
  avisosBadge,
  signOutAction,
  viewingAs,
  autoTheme = true,
  children,
}: {
  logo?: LogoImage;
  /** Saldo disponible ya formateado («0 €»). */
  balance: string;
  /** Contenido de la hoja de saldo (se pinta en el servidor). */
  wallet: React.ReactNode;
  menu: AppMenuItem[];
  avisosBadge?: number;
  signOutAction: () => Promise<void>;
  viewingAs?: { adminEmail: string; userName: string; exitAction: () => Promise<void> };
  autoTheme?: boolean;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const isRoot = ROOTS.has(pathname);
  // Enlaces a otras webs (referencias de TikTok, el sound, el material…): en la vista web de iOS un enlace con
  // target="_blank" puede no hacer nada. Se abren navegando en la propia vista y la app (Capacitor) los manda a Safari
  // o a la app de TikTok/Instagram, sin salir de Ritmya.
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || a.target !== "_blank" || a.hasAttribute("download")) return;
      let url: URL;
      try {
        url = new URL(a.href, window.location.href);
      } catch {
        return;
      }
      if (url.protocol !== "https:" && url.protocol !== "http:") return;
      // Lo propio (Ritmya y los archivos de Supabase) la app lo abre dentro: se deja como está.
      if (url.origin === window.location.origin || /(^|\.)(ritmya\.com|supabase\.co)$/i.test(url.hostname)) return;
      e.preventDefault();
      window.location.assign(url.toString());
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);
  const goBack = () => {
    if (window.history.length > 1) router.back();
    else router.push(parentOf(pathname));
  };

  return (
    <div className={`vz-panel vz-app ${autoTheme ? "vz-auto" : ""} min-h-screen bg-background pb-[calc(4.5rem+env(safe-area-inset-bottom))] text-foreground [--vz-tabbar:calc(4.5rem+env(safe-area-inset-bottom))]`}>
      {viewingAs && (
        <div className="relative z-[60] flex min-h-10 items-center justify-center gap-x-3 bg-brand px-4 py-1.5 text-center text-xs font-semibold text-white">
          <span>Modo vista de <strong>{viewingAs.userName}</strong>: solo lectura.</span>
          <form action={viewingAs.exitAction}>
            <button className="rounded-full bg-white/20 px-3 py-1 hover:bg-white/30">Volver al admin</button>
          </form>
        </div>
      )}
      <header className="sticky top-0 z-30 bg-background/90 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-lg items-center gap-3 px-4">
          {isRoot ? (
            <span className="vz-app-logo"><Logo href="/app/creador/campanas" image={logo} /></span>
          ) : (
            <button type="button" onClick={goBack} className="vz-app-round" aria-label="Volver">
              <Icon name="back" size={20} />
            </button>
          )}
          <div className="ml-auto flex items-center gap-2.5">
            <BottomSheet
              label="Tu saldo"
              trigger={({ open, expanded }) => (
                <button type="button" onClick={open} aria-expanded={expanded} aria-haspopup="dialog" className="inline-flex h-11 items-center gap-2 rounded-full border border-border bg-surface px-4 text-[15px] font-bold tabular-nums text-foreground" aria-label={`Saldo: ${balance}. Ver cobros`}>
                  <Icon name="wallet" size={18} /> {balance}
                </button>
              )}
            >
              {wallet}
            </BottomSheet>
            <BottomSheet
              label="Menú"
              trigger={({ open, expanded }) => (
                <button type="button" onClick={open} aria-expanded={expanded} aria-haspopup="dialog" className="vz-app-plus" aria-label="Más opciones">
                  <Icon name="plus" size={22} strokeWidth={2.2} />
                  {menu.some((m) => m.badge) && <span className="absolute right-0 top-0 h-2.5 w-2.5 rounded-full border-2 border-background bg-brand" aria-hidden="true" />}
                </button>
              )}
            >
              <ul className="vz-app-list">
                {menu.map((m) => (
                  <li key={m.href}>
                    <Link href={m.href} className="vz-app-row">
                      <span className="flex-1">{m.label}</span>
                      {m.badge && <span className="rounded-full bg-brand px-2 text-[11px] font-bold leading-5 text-white">{m.badge}<span className="sr-only"> pendientes</span></span>}
                      <Icon name="chevron" size={16} className="-rotate-90 text-muted" />
                    </Link>
                  </li>
                ))}
              </ul>
              <form action={viewingAs ? viewingAs.exitAction : signOutAction} className="mt-3">
                <button className="vz-app-row vz-app-card w-full text-left font-semibold text-danger">{viewingAs ? "Volver al admin" : "Cerrar sesión"}</button>
              </form>
            </BottomSheet>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-lg px-4 pb-6 pt-2">{children}</main>

      <nav aria-label="Navegación principal" className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-surface pb-[env(safe-area-inset-bottom)]">
        <ul className="mx-auto flex h-[4.5rem] max-w-lg items-stretch">
          {TABS.map((t) => {
            const active = t.match(pathname);
            const badge = t.href === "/app/creador/avisos" && avisosBadge ? avisosBadge : 0;
            return (
              <li key={t.href} className="flex-1">
                <Link href={t.href} aria-current={active ? "page" : undefined} className={`flex h-full flex-col items-center justify-center gap-1 text-[12px] font-medium ${active ? "text-brand-ink" : "text-muted"}`}>
                  <span className="relative">
                    <Icon name={t.icon} size={24} />
                    {badge > 0 && (
                      <span className="absolute -right-2.5 -top-1.5 min-w-4 rounded-full bg-brand px-1 text-center text-[10px] font-bold leading-4 text-white">
                        {badge > 9 ? "9+" : badge}
                        <span className="sr-only"> pendientes</span>
                      </span>
                    )}
                  </span>
                  {t.label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </div>
  );
}
