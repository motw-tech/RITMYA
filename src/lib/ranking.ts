import "server-only";
import { unstable_cache } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { reportError } from "@/lib/db";
import { scoreRow, type RankComponents, type RankRow } from "@/lib/ranking-rules";

/**
 * Ranking meritocrático: premia hacer bien el trabajo, no tener muchos seguidores. Los componentes se agregan en SQL
 * (función creator_ranking, sin límite de filas ni listas de ids, #130); aquí solo se aplican los puntos.
 * RULES describe cada regla con el mismo cálculo que se aplica (#124): la página las pinta desde aquí.
 */
export { POINTS, RULES, scoreRow, type RankRow } from "@/lib/ranking-rules";

function quarterStart(d = new Date()) {
  const m = Math.floor(d.getMonth() / 3) * 3 + 1;
  return `${d.getFullYear()}-${String(m).padStart(2, "0")}-01`;
}

export function quarterLabel(d = new Date()) {
  const q = Math.floor(d.getMonth() / 3) + 1;
  return `Q${q} ${d.getFullYear()}`;
}

async function compute(campaignId: string | null, since: string | null): Promise<RankRow[]> {
  const { data, error } = await createAdminClient().rpc("creator_ranking", { p_campaign: campaignId, p_since: since });
  if (error) {
    reportError("creator_ranking", error, { campaignId, since });
    return [];
  }
  return (data ?? []).map((r) => scoreRow(r as RankComponents)).sort((a, b) => b.points - a.points || b.videos - a.videos);
}

/** Caché de 5 minutos con la etiqueta "ranking" (revalidateTag("ranking") al aprobar vídeos o poner avisos). */
const cached = unstable_cache(compute, ["creator-ranking"], { revalidate: 300, tags: ["ranking"] });

export const campaignRanking = (campaignId: string) => cached(campaignId, null);
export const quarterRanking = () => cached(null, quarterStart());
