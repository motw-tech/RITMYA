import { siteUrl } from "@/lib/env";

/**
 * URL canónica del sitio (sin barra final). La única fuente es `siteUrl()` de `src/lib/env.ts`
 * (NEXT_PUBLIC_SITE_URL → dominio de producción de Vercel → URL de la preview → localhost); aquí solo se
 * reexporta para la web pública y se añade el ayudante de URLs absolutas.
 */
export { siteUrl };

/** URL absoluta de una ruta del sitio. */
export const absoluteUrl = (path = "/") => `${siteUrl()}${path.startsWith("/") ? path : `/${path}`}`;
