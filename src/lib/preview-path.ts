/**
 * Destino de la vista previa de borradores (/api/vista-previa?ruta=…): solo rutas internas de la web pública,
 * nunca otro dominio ni los paneles. Sin dependencias, para probarlo con `npm run test:web`.
 */
export function safePreviewPath(ruta: string | null | undefined): string {
  const r = ruta || "/";
  return /^\/(?!\/)[\w\-./#?=&%]*$/.test(r) && !r.startsWith("/app") && !r.startsWith("/api") ? r : "/";
}
