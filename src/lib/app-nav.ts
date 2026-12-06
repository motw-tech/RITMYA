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
