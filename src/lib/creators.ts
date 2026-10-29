import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { Creator, CreatorAccount } from "@/lib/database.types";

export const NICHES: { value: string; label: string }[] = [
  { value: "humor", label: "Humor" },
  { value: "baile", label: "Baile" },
  { value: "lifestyle", label: "Lifestyle" },
  { value: "futbol", label: "Fútbol" },
  { value: "fitness", label: "Fitness" },
  { value: "moda", label: "Moda y belleza" },
  { value: "musica", label: "Música" },
  { value: "gaming", label: "Gaming" },
  { value: "viajes", label: "Viajes" },
  { value: "comida", label: "Comida" },
  { value: "pareja", label: "Pareja y familia" },
  { value: "otros", label: "Otros" },
];

export const LANGUAGES = [
  { value: "es", label: "Español" },
  { value: "ca", label: "Catalán" },
  { value: "en", label: "Inglés" },
  { value: "pt", label: "Portugués" },
];

export interface CreatorBundle {
  creator: Creator;
  accounts: CreatorAccount[];
}

export async function getMyCreator(userId: string): Promise<CreatorBundle | null> {
  const supabase = await createClient();
  const [{ data: creator }, { data: accounts }] = await Promise.all([
    supabase.from("creators").select("*").eq("user_id", userId).maybeSingle(),
    supabase.from("creator_accounts").select("*").eq("creator_id", userId).order("created_at"),
  ]);
  if (!creator) return null;
  return { creator, accounts: accounts ?? [] };
}

/** Métrica principal del creador: la cuenta con más vídeos verificados (TikTok primero). */
export function primaryAccount(accounts: CreatorAccount[]): CreatorAccount | null {
  const verified = accounts.filter((a) => a.verified && a.median_views_30d != null);
  const pool = verified.length ? verified : accounts.filter((a) => a.median_views_30d != null);
  if (pool.length === 0) return null;
  return [...pool].sort((a, b) => (a.platform === "tiktok" ? -1 : 1) - (b.platform === "tiktok" ? -1 : 1) || (b.median_views_30d ?? 0) - (a.median_views_30d ?? 0))[0];
}
