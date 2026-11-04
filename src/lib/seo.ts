import "server-only";
import type { Metadata } from "next";
import { getPageMeta, getTheme, type PageSlug } from "@/lib/config";
import { absoluteUrl } from "@/lib/site-url";

export const SITE_DESCRIPTION =
  "Marketplace que conecta artistas y sellos con creadores de contenido con cara. Campañas con presupuesto cerrado; los creadores cobran por vídeo aprobado.";

/** Título de la home y de las páginas sin título propio (también el `default` del layout raíz). */
export const defaultTitle = (siteName: string) => `${siteName} — Tu sound en decenas de cuentas reales`;

/** Páginas con su propia imagen (src/app/(site)/<slug>/opengraph-image.tsx); el resto usan la general. */
const OWN_OG_IMAGE = new Set<PageSlug>(["artistas", "creadores", "precios"]);

/**
 * Metadatos de una página pública: título y descripción (editables en Admin → Web → Páginas, con estos valores
 * por defecto), canonical absoluto, Open Graph y tarjeta de X.
 * El openGraph de una página sustituye ENTERO al del layout, así que aquí van siempre siteName, título e imagen
 * (#361); la de X es la misma que la de Open Graph de esa página.
 */
export async function pageMetadata(slug: PageSlug, d: { title?: string; description: string; path: string; noindex?: boolean }): Promise<Metadata> {
  const [meta, theme] = await Promise.all([getPageMeta(slug), getTheme()]);
  const title = meta.seo_title || d.title;
  const socialTitle = title || defaultTitle(theme.site_name);
  const description = meta.seo_description || d.description;
  const url = absoluteUrl(d.path);
  const image = OWN_OG_IMAGE.has(slug) ? `/${slug}/opengraph-image` : "/opengraph-image";
  return {
    ...(title ? { title } : {}),
    description,
    alternates: { canonical: url },
    openGraph: { type: "website", locale: "es_ES", siteName: theme.site_name, url, title: socialTitle, description, images: [{ url: image, width: 1200, height: 630 }] },
    twitter: { card: "summary_large_image", title: socialTitle, description, images: [image] },
    ...(d.noindex ? { robots: { index: false, follow: true } } : {}),
  };
}

/** JSON-LD seguro para <script type="application/ld+json"> (escapa "<" para que no pueda cerrar la etiqueta). */
export const jsonLd = (data: unknown) => JSON.stringify(data).replace(/</g, "\\u003c");
