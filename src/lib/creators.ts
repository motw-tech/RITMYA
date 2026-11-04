import "server-only";
import { createClient } from "@/lib/supabase/server";
import { pickPrimaryAccount } from "@/lib/pricing";
import type { Creator, CreatorAccount } from "@/lib/database.types";

/* Nichos, idiomas y países: src/lib/niches.ts (lista única). */

export interface CreatorBundle {
  creator: Creator;
  accounts: CreatorAccount[];
}

export async function getMyCreator(userId: string): Promise<CreatorBundle | null> {
  const supabase = await createClient();
  const [{ data: creator }, { data: accounts }] = await Promise.all([
    supabase.from("creators").select("*").eq("user_id", userId).maybeSingle(),
    supabase.from("creator_accounts").select("*").eq("creator_id", userId).neq("link_status", "unlinked").order("created_at"),
  ]);
  if (!creator) return null;
  return { creator, accounts: accounts ?? [] };
}

/**
 * Cuenta que se enseña como métrica principal: la medida automáticamente con más views (pickPrimaryAccount) y, si
 * no hay ninguna, la que tenga más views aunque sean cifras escritas a mano (solo informativo).
 */
export function primaryAccount(accounts: CreatorAccount[]): CreatorAccount | null {
  const live = accounts.filter((a) => a.link_status !== "unlinked");
  return pickPrimaryAccount(live) ?? [...live].filter((a) => a.median_views_30d != null).sort((a, b) => (b.median_views_30d ?? 0) - (a.median_views_30d ?? 0))[0] ?? null;
}
