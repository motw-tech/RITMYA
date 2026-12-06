/**
 * Variables de entorno que también puede usar el navegador: la URL pública y la URL y clave anónima de Supabase.
 * Separadas de env.ts (solo servidor) para que el código del navegador no arrastre la lista de variables del
 * servidor: antes llegaban al bundle los nombres SUPABASE_SERVICE_ROLE_KEY, REDSYS_SECRET_KEY, ADYEN_*… (los valores
 * no, pero sí los nombres; auditoría de Joan, 05/12/2026).
 */

/** URL pública sin barra final: NEXT_PUBLIC_SITE_URL → dominio de producción de Vercel → URL de la preview → localhost. */
export function siteUrl(): string {
  const explicit = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  // Solo si es una URL http(s) válida: un valor mal puesto no debe acabar en enlaces de correos ni en el canonical.
  if (explicit && /^https?:\/\/[^\s/]+(\/[^\s]*)?$/i.test(explicit)) return explicit.replace(/\/+$/, "");
  if (process.env.VERCEL_ENV === "production" && process.env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;
  if (process.env.NEXT_PUBLIC_VERCEL_URL) return `https://${process.env.NEXT_PUBLIC_VERCEL_URL}`;
  return "http://localhost:3000";
}

/** URL y clave pública de Supabase (también en el navegador: Next inyecta las NEXT_PUBLIC_* en el build). */
export function supabasePublicEnv(): { url: string; anonKey: string } {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) throw new Error("Faltan NEXT_PUBLIC_SUPABASE_URL o NEXT_PUBLIC_SUPABASE_ANON_KEY.");
  return { url, anonKey };
}
