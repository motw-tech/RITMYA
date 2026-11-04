import type { MetadataRoute } from "next";
import { getCases, getConfigUpdatedAt } from "@/lib/config";
import { absoluteUrl } from "@/lib/site-url";

export const revalidate = 3600;

/** sitemap.xml con las páginas públicas indexables (/casos solo si hay casos publicados). */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [cases, updated] = await Promise.all([getCases(), getConfigUpdatedAt()]);
  const lastModified = updated ?? new Date();
  const pages: [string, number][] = [
    ["/", 1],
    ["/creadores", 0.9],
    ["/artistas", 0.9],
    ["/precios", 0.8],
    ["/como-funciona", 0.8],
    ["/contacto", 0.6],
    ["/registro", 0.6],
    ["/legal", 0.2],
  ];
  if (cases.length) pages.push(["/casos", 0.6]);
  return pages.map(([path, priority]) => ({ url: absoluteUrl(path), lastModified, changeFrequency: "weekly", priority }));
}
