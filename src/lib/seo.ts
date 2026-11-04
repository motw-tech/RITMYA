import "server-only";
import type { Metadata } from "next";
import { getPageMeta, type PageSlug } from "@/lib/config";
import { absoluteUrl } from "@/lib/site-url";

export const SITE_DESCRIPTION =
  "Marketplace que conecta artistas y sellos con creadores de contenido con cara. Campañas con presupuesto cerrado; los creadores cobran por vídeo aprobado.";

/**
 * Metadatos de una página pública: título y descripción (editables en Admin → Web → Páginas, con estos valores
 * por defecto), canonical absoluto, Open Graph y tarjeta de X. La imagen OG sale de opengraph-image.tsx.
 */
export async function pageMetadata(slug: PageSlug, d: { title?: string; description: string; path: string; noindex?: boolean }): Promise<Metadata> {
  const meta = await getPageMeta(slug);
  const title = meta.seo_title || d.title;
  const description = meta.seo_description || d.description;
  const url = absoluteUrl(d.path);
  return {
    ...(title ? { title } : {}),
    description,
    alternates: { canonical: url },
    // Imagen general (src/app/opengraph-image.tsx); las páginas con su propio opengraph-image la sustituyen.
    openGraph: { type: "website", locale: "es_ES", url, description, images: [{ url: "/opengraph-image", width: 1200, height: 630 }], ...(title ? { title } : {}) },
    twitter: { card: "summary_large_image", description, images: ["/opengraph-image"], ...(title ? { title } : {}) },
    ...(d.noindex ? { robots: { index: false, follow: true } } : {}),
  };
}

/** JSON-LD seguro para <script type="application/ld+json"> (escapa "<" para que no pueda cerrar la etiqueta). */
export const jsonLd = (data: unknown) => JSON.stringify(data).replace(/</g, "\\u003c");
