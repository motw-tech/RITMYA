/**
 * ¿Se puede servir esta imagen con el optimizador de Next (next/image)? Solo las del Storage público de nuestro
 * proyecto (es lo único que admite `images.remotePatterns` en next.config.ts). Las URLs externas que pega el admin, los
 * SVG (el optimizador no los acepta) y el Storage local de `supabase start` (Next 16 no optimiza IPs locales) siguen
 * con un <img> normal.
 */
export function isOptimizableStorageImage(url: string | null | undefined, supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? ""): boolean {
  if (!url || !supabaseUrl) return false;
  let base: URL;
  let img: URL;
  try {
    base = new URL(supabaseUrl);
    img = new URL(url);
  } catch {
    return false;
  }
  if (img.origin !== base.origin) return false;
  if (!img.pathname.startsWith("/storage/v1/object/public/")) return false;
  if (/\.svg$/i.test(img.pathname)) return false;
  const host = base.hostname;
  if (host === "localhost" || host.endsWith(".localhost") || /^127\./.test(host) || host === "[::1]" || /^(10|192\.168)\./.test(host)) return false;
  return true;
}
