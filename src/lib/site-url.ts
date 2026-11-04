/**
 * URL canónica del sitio (sin barra final). Nunca cae a localhost: si falta NEXT_PUBLIC_SITE_URL se usa la de producción.
 * En un build de producción sin la variable se avisa en consola para que se configure en Vercel.
 */
const FALLBACK = "https://viralizamos.vercel.app";

let warned = false;

export function siteUrl(): string {
  const v = (process.env.NEXT_PUBLIC_SITE_URL || "").trim().replace(/\/+$/, "");
  if (/^https?:\/\/[^\s]+$/i.test(v)) return v;
  if (!warned && process.env.NODE_ENV === "production") {
    warned = true;
    console.warn(`[site-url] NEXT_PUBLIC_SITE_URL no está configurada o no es válida; se usa ${FALLBACK}.`);
  }
  return FALLBACK;
}

/** URL absoluta de una ruta del sitio. */
export const absoluteUrl = (path = "/") => `${siteUrl()}${path.startsWith("/") ? path : `/${path}`}`;
