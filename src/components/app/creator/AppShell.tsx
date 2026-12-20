"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Suspense, use, useEffect, useLayoutEffect, useRef, useState, useTransition, ViewTransition } from "react";
import { backAction, isAncestorNav, isForwardNav } from "@/lib/app-nav";
import { haptic } from "@/lib/native";
import { Logo, type LogoImage } from "@/components/Logo";
import { Icon, type IconName } from "@/components/app/icons";
import { BottomSheet } from "./BottomSheet";
import { SubmitButton } from "@/components/app/SubmitButton";
import "./app-transitions.css";

export interface AppMenuItem {
  href: string;
  label: string;
  badge?: string;
}

export type AppRole = "creador" | "artista";

interface Tab {
  href: string;
  label: string;
  icon: IconName;
  match: (p: string) => boolean;
}

/**
 * Navegación de cada app (especificación del 20/11/2026): tres botones abajo, el del centro un círculo naranja grande.
 * No hay pestaña de Avisos: lo pendiente se ve en Mis campañas y llega por notificación push.
 *
 * - Creador: Mis campañas · Campañas (centro) · Cuenta.
 * - Artista: Mis campañas · Crear (centro, «+») · Cuenta.
 *
 * Aquí y no en el layout porque `match` y `parentOf` son funciones (no pasan del servidor al cliente).
 */
const NAV: Record<AppRole, { home: string; left: Tab; center: Tab; right: Tab; roots: string[]; parentOf: (p: string) => string }> = {
  creador: {
    home: "/app/creador/campanas",
    left: { href: "/app/creador/mis-campanas", label: "Mis campañas", icon: "list", match: (p) => /^\/app\/creador\/(mis-campanas|videos)(\/|$)/.test(p) },
    center: { href: "/app/creador/campanas", label: "Campañas", icon: "music", match: (p) => /^\/app\/creador\/(campanas|eventos|premios|ranking)(\/|$)/.test(p) },
    right: { href: "/app/creador/cuenta", label: "Cuenta", icon: "user", match: (p) => /^\/app\/creador\/(cuenta|referidos|cuentas-vinculadas)(\/|$)/.test(p) },
    roots: ["/app/creador", "/app/creador/mis-campanas", "/app/creador/campanas", "/app/creador/cuenta"],
    parentOf: (p) =>
      p.startsWith("/app/creador/campanas/") ? "/app/creador/campanas" : p.startsWith("/app/creador/eventos/") ? "/app/creador/eventos" : /^\/app\/creador\/(referidos|cuentas-vinculadas|cuenta\/|estadisticas|ayuda|dinero)/.test(p) ? "/app/creador/cuenta" : p.startsWith("/app/creador/videos") ? "/app/creador/mis-campanas" : "/app/creador/campanas",
  },
  artista: {
    home: "/app/artista/campanas",
    left: { href: "/app/artista/campanas", label: "Mis campañas", icon: "list", match: (p) => /^\/app\/artista\/campanas(\/|$)/.test(p) && !p.startsWith("/app/artista/campanas/nueva") },
    center: { href: "/app/artista/campanas/nueva", label: "Crear", icon: "plus", match: (p) => /^\/app\/artista\/(campanas\/nueva|macroinfluencers|eventos)(\/|$)/.test(p) },
    right: { href: "/app/artista/cuenta", label: "Cuenta", icon: "user", match: (p) => /^\/app\/artista\/(cuenta|dinero|organizacion|referidos|ayuda|avisos)(\/|$)/.test(p) },
    // «Crear» es una pestaña: sin flecha de volver, y Atrás de Android lleva a inicio (revisión de la app, 11/12/2026).
    roots: ["/app/artista", "/app/artista/campanas", "/app/artista/campanas/nueva", "/app/artista/cuenta"],
    parentOf: (p) => {
      const sub = /^(\/app\/artista\/(?:campanas|eventos)\/[^/]+)\/.+/.exec(p);
      if (sub) return sub[1];
      if (p.startsWith("/app/artista/campanas/")) return "/app/artista/campanas";
      if (p.startsWith("/app/artista/eventos/")) return "/app/artista/eventos";
      return "/app/artista/cuenta";
    },
  },
};

/**
 * Transiciones entre pantallas (fase 9): solo en las navegaciones marcadas, no en cada acción del servidor. Pestañas:
 * fundido corto («vz-tab»); volver: la pantalla sale hacia la derecha («vz-back»). Ver «Transiciones de la app» en
 * globals.css (sin animación con «reducir movimiento»). Si el WebView no tiene View Transitions, se cambia sin más.
 */
const TAB_TRANSITION = ["vz-tab"];
const BACK_TRANSITION = ["vz-back"];
/** Pantalla interior: entra deslizándose desde la derecha (auditoría de Joan, 05/12/2026). */
const FORWARD_TRANSITION = ["vz-forward"];

/**
 * Panel dentro de la app de iOS (especificación «RITMYA · app móvil», 20/11/2026), para el creador y el artista.
 * Cabecera con el logo (o volver en las páginas interiores); en el creador, además, la pastilla de la cartera (→ Mi
 * cartera) y «+» (hoja «Más»). El artista no tiene nada arriba. En la web se usa PaperShell.
 */
/** Un valor que puede llegar después (promesa del layout): la barra y la cabecera se pintan sin esperarlo. */
type Later<T> = T | Promise<T>;
function useLater<T>(v: Later<T>): T {
  return v instanceof Promise ? use(v) : v;
}
function BalanceText({ value }: { value: Later<string | undefined> }) {
  return <>{useLater(value) ?? "—"}</>;
}
function PendingDot({ value }: { value: Later<boolean> }) {
  if (!useLater(value)) return null;
  return (
    <>
      <span className="vz-tabbar-dot" aria-hidden="true" />
      <span className="sr-only"> (tienes algo por hacer)</span>
    </>
  );
}

/** Tiempo en segundo plano a partir del cual, al volver, se recargan los datos de la pantalla. */
const RESUME_REFRESH_MS = 5 * 60_000;

export function AppShell({
  role,
  logo,
  balance,
  menu,
  pendingDot = false,
  viewingAs,
  children,
}: {
  role: AppRole;
  logo?: LogoImage;
  /** Solo creador: cartera ya formateada («500 €»), o «—» si no se ha podido leer. Puede llegar después (promesa). */
  balance?: Later<string>;
  /** Solo creador: hoja «Más». */
  menu?: AppMenuItem[];
  /** Punto naranja en «Mis campañas»: hay algo por hacer. Puede llegar después (promesa). */
  pendingDot?: Later<boolean>;
  viewingAs?: { adminEmail: string; userName: string; exitAction: () => Promise<void> };
  children: React.ReactNode;
}) {
  const nav = NAV[role];
  const pathname = usePathname();
  const router = useRouter();
  const isRoot = nav.roots.includes(pathname);
  // Navegación a una pantalla interior en curso: barra fina arriba para que el toque se note aunque el servidor tarde
  // (audio de Joan, 10/12/2026: «algunos puntos se quedan parados»).
  const [navPending, startNav] = useTransition();
  // Pantallas del panel por las que se ha pasado en esta sesión, en orden (revisión de la app, 11/12/2026). Volver usa
  // el historial solo si la anterior es del panel: antes miraba window.history.length, que cuenta también el acceso, el
  // alta o el asistente de «Crear», y volver desde la primera pantalla llevaba al login o a un formulario vacío.
  // Al volver a la app tras un rato en segundo plano, datos frescos (punto 10 de la auditoría de la app, 17/12/2026):
  // antes la pantalla seguía con lo de hace horas hasta que se navegaba. visibilitychange funciona en los dos WebViews.
  useEffect(() => {
    let hiddenAt = 0;
    const onVisibility = () => {
      if (document.visibilityState === "hidden") hiddenAt = Date.now();
      else if (hiddenAt && Date.now() - hiddenAt > RESUME_REFRESH_MS) router.refresh();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [router]);
  const visited = useRef<string[]>([]);
  const replacing = useRef(false);
  useEffect(() => {
    const v = visited.current;
    if (replacing.current && v.length) v[v.length - 1] = pathname;
    else if (v[v.length - 2] === pathname) v.pop();
    else if (v[v.length - 1] !== pathname) v.push(pathname);
    replacing.current = false;
  }, [pathname]);
  // Volver con el historial (router.back) no lleva tipo de transición: mientras vuelve, la salida hacia la derecha es la
  // animación por defecto, y se quita en cuanto cambia la ruta (las acciones del servidor no se animan).
  const [backing, setBacking] = useState<string | null>(null);
  if (backing && backing !== pathname) setBacking(null);
  const previous = () => visited.current[visited.current.length - 2] ?? null;
  /** Vuelve a `target`: con el historial si es la pantalla anterior; si no, la sustituye (sin dejar un bucle detrás). */
  const backTo = (target: string) => {
    if (previous() === target.split(/[?#]/)[0]) {
      setBacking(pathname);
      router.back();
    } else {
      replacing.current = true;
      router.replace(target, { transitionTypes: BACK_TRANSITION });
    }
  };
  const backToRef = useRef(backTo);
  useEffect(() => {
    backToRef.current = backTo;
  });
  // Enlaces a otras webs (referencias de TikTok, el sound, el material…): en la vista web de iOS un enlace con
  // target="_blank" puede no hacer nada. Se abren navegando en la propia vista y la app (Capacitor) los manda a Safari
  // o a la app de TikTok/Instagram, sin salir de Ritmya.
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || a.hasAttribute("download")) return;
      let url: URL;
      try {
        url = new URL(a.href, window.location.href);
      } catch {
        return;
      }
      // «Volver a la campaña» y otros enlaces a una pantalla de la que cuelga esta: es volver, no una pantalla nueva
      // (antes entraba deslizándose y la flecha de volver llevaba otra vez aquí, en bucle).
      if (!a.target && !a.closest("[data-no-slide]") && isAncestorNav(window.location.pathname, url, window.location.origin)) {
        e.preventDefault();
        haptic("tap");
        backToRef.current(url.pathname + url.search + url.hash);
        return;
      }
      // Pantalla interior (auditoría de Joan: «al tocar, la pantalla entra deslizándose»): la navegación la hace el
      // router con el tipo «vz-forward» (Link ve el preventDefault y no navega otra vez). Lo demás sigue como estaba.
      if (!a.target && !a.closest("[data-no-slide]") && isForwardNav(window.location.pathname, url, window.location.origin, nav.roots, nav.parentOf(window.location.pathname))) {
        e.preventDefault();
        haptic("tap");
        startNav(() => router.push(url.pathname + url.search + url.hash, { transitionTypes: FORWARD_TRANSITION }));
        return;
      }
      if (a.target !== "_blank") return;
      if (url.protocol !== "https:" && url.protocol !== "http:") return;
      // Lo nuestro con sesión (plantilla de factura, archivos de la organización): se abre en la propia vista. Con
      // target="_blank", iOS lo mandaba a Safari, donde no hay sesión y salía el login (revisión de la app, 11/12/2026).
      if (url.origin === window.location.origin) {
        e.preventDefault();
        window.location.assign(url.toString());
        return;
      }
      // Archivos firmados de Supabase y otras páginas de Ritmya: no piden sesión, se dejan como están.
      if (/(^|\.)(ritmya\.com|supabase\.co)$/i.test(url.hostname)) return;
      e.preventDefault();
      window.location.assign(url.toString());
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [nav, router]);
  const goBack = (tap = true) => {
    if (tap) haptic("tap");
    if (previous()) {
      setBacking(pathname);
      router.back();
    } else backTo(nav.parentOf(pathname));
  };
  // Botón o gesto Atrás de Android (M9 del code review final): MainActivity pregunta a window.ritmyaBack. Cierra la hoja
  // abierta, vuelve de una pantalla interior, va de otra pestaña a la de inicio y solo en inicio deja salir de la app.
  // Sin este panel (acceso, onboarding…), la app vuelve con el historial de la vista web. En la web no se usa.
  const goBackRef = useRef(goBack);
  useEffect(() => {
    goBackRef.current = goBack;
  });
  useEffect(() => {
    const w = window as Window & { ritmyaBack?: () => string };
    const handler = () => {
      const dialogOpen = document.querySelector('[role="dialog"][aria-modal="true"]') !== null;
      const action = backAction(window.location.pathname, nav.roots, nav.home, dialogOpen);
      if (action === "exit") return "exit";
      // Fuera de la llamada de Android (que espera la respuesta), como un toque más.
      setTimeout(() => {
        if (action === "close") document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
        else if (action === "home") {
          replacing.current = true;
          router.replace(nav.home, { transitionTypes: TAB_TRANSITION });
        }
        else goBackRef.current(false);
      }, 0);
      return "handled";
    };
    w.ritmyaBack = handler;
    return () => {
      if (w.ritmyaBack === handler) delete w.ritmyaBack;
    };
  }, [nav, router]);
  // Al volver a la app tras un rato en segundo plano (más de 1 min), la pantalla se actualiza sola, sin dejar de verse:
  // las pestañas guardan lo cargado 2 min (staleTimes en next.config.ts) y así no se queda nada viejo al volver.
  useEffect(() => {
    let hiddenAt = 0;
    const onVisibility = () => {
      if (document.visibilityState === "hidden") hiddenAt = Date.now();
      else if (hiddenAt && Date.now() - hiddenAt > 60_000) router.refresh();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [router]);
  // Pestañas: datos completos precargados (prefetch) y vibración corta al tocar. La pestaña tocada se marca al momento,
  // sin esperar a que llegue la pantalla; en cuanto cambia la ruta manda la ruta.
  const [tapped, setTapped] = useState<{ href: string; from: string } | null>(null);
  if (tapped && tapped.from !== pathname) setTapped(null);
  const isActive = (t: Tab) => (tapped ? tapped.href === t.href : t.match(pathname));
  // Como en una app (revisión de la app, 11/12/2026): cambiar de pestaña no deja entradas en el historial (volver o
  // deslizar desde el borde no recorre las pestañas), cada pestaña vuelve a donde se había bajado, y tocar la pestaña
  // en la que ya se está sube arriba del todo.
  const tabScroll = useRef<Record<string, number>>({});
  const pendingScroll = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (pendingScroll.current === null) return;
    window.scrollTo(0, pendingScroll.current);
    pendingScroll.current = null;
  }, [pathname]);
  const onTab = (t: Tab, e: React.MouseEvent) => {
    haptic("tap");
    if (pathname === t.href) {
      e.preventDefault();
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    // Desde una pantalla interior, la pestaña en la que está: volver a la pantalla de la pestaña si es la anterior.
    if (t.match(pathname) && previous() === t.href) {
      e.preventDefault();
      setBacking(pathname);
      router.back();
      return;
    }
    tabScroll.current[pathname] = window.scrollY;
    pendingScroll.current = t.match(pathname) ? 0 : (tabScroll.current[t.href] ?? 0);
    replacing.current = true;
    if (!t.match(pathname)) setTapped({ href: t.href, from: pathname });
  };

  const sideTab = (t: Tab, dot: Later<boolean>) => {
    const active = isActive(t);
    return (
      <li className="flex-1">
        <Link href={t.href} prefetch replace scroll={false} transitionTypes={TAB_TRANSITION} onClick={(e) => onTab(t, e)} aria-current={active ? "page" : undefined} className={`flex h-full flex-col items-center justify-center gap-1 text-[12px] font-semibold ${active ? "text-brand-ink" : "text-muted"}`}>
          <span className="relative">
            <Icon name={t.icon} size={24} strokeWidth={active ? 2.1 : 1.8} />
            <Suspense fallback={null}>
              <PendingDot value={dot} />
            </Suspense>
          </span>
          {t.label}
        </Link>
      </li>
    );
  };
  const centerActive = isActive(nav.center);

  return (
    <div className="vz-panel vz-app min-h-screen bg-background pb-[calc(4.75rem+env(safe-area-inset-bottom))] text-foreground [--vz-tabbar:calc(4.75rem+env(safe-area-inset-bottom))]">
      {viewingAs && (
        <div className="relative z-[60] flex min-h-10 items-center justify-center gap-x-3 bg-brand px-4 py-1.5 text-center text-xs font-semibold text-on-brand">
          <span>Modo vista de <strong>{viewingAs.userName}</strong>: solo lectura.</span>
          <form action={viewingAs.exitAction}>
            <SubmitButton className="rounded-full bg-white/20 px-3 py-1 hover:bg-white/30" pendingText="Volviendo…">Volver al admin</SubmitButton>
          </form>
        </div>
      )}
      <header className="sticky top-0 z-30 bg-background/90 backdrop-blur">
        {navPending && <div className="vz-app-navbar" role="progressbar" aria-label="Cargando" />}
        <div className="mx-auto flex h-16 max-w-lg items-center gap-3 px-5">
          {isRoot ? (
            <span className="vz-app-logo"><Logo href={nav.home} image={logo} /></span>
          ) : (
            <button type="button" onClick={() => goBack()} className="vz-app-round" aria-label="Volver">
              <Icon name="back" size={20} />
            </button>
          )}
          {role === "creador" && (
            <div className="ml-auto flex items-center gap-2.5">
              <Link href="/app/creador/dinero" className="inline-flex h-11 items-center gap-2 rounded-full border border-border bg-surface px-4 text-[15px] font-bold tabular-nums text-foreground" >
                <Icon name="wallet" size={18} /> <span className="sr-only">Mi cartera: </span>
                <Suspense fallback="—">
                  <BalanceText value={balance} />
                </Suspense>
              </Link>
              {menu && (
                <BottomSheet
                  label="Más"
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
                          {m.badge && <span className="h-2.5 w-2.5 rounded-full bg-brand" aria-hidden="true" />}
                          {m.badge && <span className="sr-only"> (tienes algo por hacer)</span>}
                          <Icon name="chevron" size={16} className="-rotate-90 text-muted" />
                        </Link>
                      </li>
                    ))}
                  </ul>
                </BottomSheet>
              )}
            </div>
          )}
        </div>
      </header>

      <ViewTransition update={{ "vz-tab": "vz-page-fade", "vz-back": "vz-page-back", "vz-forward": "vz-page-forward", default: backing ? "vz-page-back" : "none" }} default="none">
        <main className="mx-auto w-full max-w-lg px-5 pb-6 pt-2 [--vz-px:1.25rem]">{children}</main>
      </ViewTransition>

      {/* data-no-slide: las pestañas llevan su fundido; sin él, «Crear» del artista (fuera de roots) entraba deslizando
          y vibraba dos veces (auditoría post-Joan). */}
      <nav data-no-slide aria-label="Navegación principal" className="vz-tabbar fixed inset-x-0 bottom-0 z-40 border-t border-border bg-surface pb-[env(safe-area-inset-bottom)]">
        <ul className="mx-auto flex h-[4.75rem] max-w-lg items-stretch">
          {sideTab(nav.left, pendingDot)}
          <li className="flex-1">
            <Link href={nav.center.href} prefetch replace scroll={false} transitionTypes={TAB_TRANSITION} onClick={(e) => onTab(nav.center, e)} aria-current={centerActive ? "page" : undefined} className={`flex h-full flex-col items-center justify-start gap-1 text-[12px] font-semibold ${centerActive ? "text-brand-ink" : "text-muted"}`}>
              <span className="vz-tabbar-center">
                <Icon name={nav.center.icon} size={role === "artista" ? 30 : 26} strokeWidth={2.2} />
              </span>
              {nav.center.label}
            </Link>
          </li>
          {sideTab(nav.right, false)}
        </ul>
      </nav>
    </div>
  );
}
