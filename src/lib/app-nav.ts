/**
 * Transiciones de la app (auditoría de Joan, 05/12/2026: «al tocar los mensajes, la pantalla entra deslizándose»):
 * ¿un toque en un enlace abre una pantalla interior (entra deslizándose desde la derecha)? Solo enlaces del propio panel
 * (`/app/…`) a otra ruta que no sea una pestaña raíz ni la pantalla de la que se viene: cambiar de apartado
 * (`?apartado=`), volver a una lista o saltar a otra pestaña no se anima así.
 */
export function isForwardNav(fromPath: string, to: URL, origin: string, roots: readonly string[], parent: string): boolean {
  if (to.origin !== origin) return false;
  const path = to.pathname.replace(/\/+$/, "") || "/";
  const from = fromPath.replace(/\/+$/, "") || "/";
  if (!path.startsWith("/app/") || path === from) return false;
  if (roots.includes(path) || path === parent) return false;
  // Ficheros y rutas que no son pantallas (descargas, exportaciones, API).
  if (/\.[a-z0-9]{2,5}$/i.test(path) || /\/(export|api)(\/|$)/.test(path)) return false;
  return true;
}

/**
 * Enlace a una pantalla de la que cuelga la actual («Volver a la campaña» desde Editar o el informe, «Todos los
 * eventos» desde un evento): en la app es volver, no una pantalla nueva (revisión de la app, 11/12/2026). Solo dentro
 * de un panel (/app/<rol>/…), nunca a la raíz del panel.
 */
export function isAncestorNav(fromPath: string, to: URL, origin: string): boolean {
  if (to.origin !== origin) return false;
  const path = to.pathname.replace(/\/+$/, "") || "/";
  const from = fromPath.replace(/\/+$/, "") || "/";
  if (!/^\/app\/[^/]+\/[^/]+/.test(path)) return false;
  return from.startsWith(path + "/");
}

export type BackAction = "close" | "home" | "back" | "exit";

/**
 * Botón o gesto Atrás de Android (M9 del code review final; MainActivity pregunta a window.ritmyaBack):
 * - con una hoja o un diálogo abierto, Atrás lo cierra;
 * - en una pantalla interior, vuelve (como la flecha de la cabecera);
 * - en otra pestaña raíz, va a la de inicio;
 * - solo en la pestaña de inicio sale de la app.
 */
export function backAction(pathname: string, roots: readonly string[], home: string, dialogOpen: boolean): BackAction {
  if (dialogOpen) return "close";
  const path = pathname.replace(/\/+$/, "") || "/";
  if (path === home) return "exit";
  if (roots.includes(path)) return "home";
  return "back";
}
