import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/site-url";

/** robots.txt: la web pública se indexa; paneles, acceso y rutas internas no. */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: "*", allow: "/", disallow: ["/app", "/auth", "/entrar", "/api"] }],
    sitemap: `${siteUrl()}/sitemap.xml`,
    host: siteUrl(),
  };
}
