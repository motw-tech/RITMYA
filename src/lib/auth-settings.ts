import "server-only";
import type { OAuthProvider } from "@/lib/auth-providers";

/**
 * Proveedores OAuth realmente activados en Supabase (endpoint público /auth/v1/settings).
 * Sirve para no mostrar botones que devolverían "provider is not enabled". Se cachea 60 s.
 */
export async function getEnabledProviders(): Promise<Set<OAuthProvider> | null> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return null;
  try {
    const res = await fetch(`${url}/auth/v1/settings`, { headers: { apikey: key }, next: { revalidate: 60 } });
    if (!res.ok) return null;
    const json = (await res.json()) as { external?: Record<string, boolean> };
    const ext = json.external ?? {};
    const on = new Set<OAuthProvider>();
    for (const p of ["google", "apple", "facebook", "discord", "twitch", "spotify", "twitter"] as OAuthProvider[]) if (ext[p]) on.add(p);
    return on;
  } catch {
    return null; // sin red: no filtramos
  }
}
