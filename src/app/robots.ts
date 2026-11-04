import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/site-url";

/**
 * robots.txt: la web pública se indexa; paneles y rutas internas no. /entrar y /recuperar NO se bloquean aquí: si no
 * se pueden rastrear, el buscador no ve su `noindex` (metadata y X-Robots-Tag) y puede listar la URL igualmente (#362).
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: "*", allow: "/", disallow: ["/app", "/auth", "/api"] }],
    sitemap: `${siteUrl()}/sitemap.xml`,
    host: siteUrl(),
  };
}
