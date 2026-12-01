"use client";
import { createContext, useContext, useState, type MouseEvent, type ReactNode } from "react";

/**
 * Pestañas que cambian en el navegador, sin volver a pedir la página. Antes cada pestaña era un enlace `?t=…`: Next
 * pintaba el esqueleto de carga, la página encogía y en el móvil (sobre todo en la app) el scroll saltaba arriba.
 * Ahora el servidor pinta todas las pestañas, aquí solo se enseña la elegida y la URL se actualiza con replaceState
 * (Next la integra en su router, así que al refrescar o tras una acción sigue en la misma pestaña). Sin JS, los
 * enlaces siguen funcionando como antes.
 */
const TabsContext = createContext<{ active: string; select: (key: string) => void } | null>(null);

export function ClientTabs({ initial, param = "t", children }: { initial: string; param?: string; children: ReactNode }) {
  const [active, setActive] = useState(initial);
  // Si el servidor manda otra pestaña (p. ej. una acción redirige a ?t=videos), se respeta.
  const [prevInitial, setPrevInitial] = useState(initial);
  if (initial !== prevInitial) {
    setPrevInitial(initial);
    setActive(initial);
  }
  const select = (key: string) => {
    setActive(key);
    const url = new URL(window.location.href);
    url.searchParams.set(param, key);
    // Estado null: así Next sincroniza su router con la URL nueva y no la devuelve a la pestaña anterior tras una acción.
    window.history.replaceState(null, "", url);
  };
  return <TabsContext.Provider value={{ active, select }}>{children}</TabsContext.Provider>;
}

export function TabLink({ k, href, className, activeClassName, idleClassName, children }: { k: string; href: string; className: string; activeClassName: string; idleClassName: string; children: ReactNode }) {
  const ctx = useContext(TabsContext);
  const active = ctx?.active === k;
  const onClick = (e: MouseEvent<HTMLAnchorElement>) => {
    if (!ctx || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    ctx.select(k);
  };
  return (
    <a href={href} onClick={onClick} aria-current={active ? "page" : undefined} className={`${className} ${active ? activeClassName : idleClassName}`}>
      {children}
    </a>
  );
}

export function TabPanel({ k, children }: { k: string; children: ReactNode }) {
  const ctx = useContext(TabsContext);
  return <div hidden={ctx?.active !== k}>{children}</div>;
}
