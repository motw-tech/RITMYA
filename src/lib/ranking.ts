import "server-only";
import { unstable_cache } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { reportError, toJson } from "@/lib/db";
import { fetchAll } from "@/lib/paginate";
import { madridQuarter, previousQuarter, scoreRow, type Quarter, type RankComponents, type RankRow } from "@/lib/ranking-rules";

/**
 * Ranking meritocrático: premia hacer bien el trabajo, no tener muchos seguidores. Una sola fuente de verdad: los
 * componentes se agregan en SQL (función creator_ranking: vídeos, entregas a tiempo, views sobre la mediana de la
 * cuenta vinculada, campañas terminadas, rachas, avisos y penalizaciones; sin límite de filas ni listas de ids,
 * #130) y aquí solo se aplican los puntos de RULES (#124). Trimestres en hora de Madrid; al cerrar cada trimestre
 * se guarda la foto (ranking_snapshots) para que el resultado premiado no cambie después (#117, #222).
 */
export { POINTS, RULES, scoreRow, type RankRow } from "@/lib/ranking-rules";

export function quarterLabel(d = new Date()) {
  return madridQuarter(d).label;
}

async function compute(campaignId: string | null, since: string | null, until: string | null): Promise<RankRow[]> {
  // Todas las filas: PostgREST corta las RPC de conjuntos a max_rows (1000); se pagina con un orden total (#auditoría I7).
  const admin = createAdminClient();
  let data: RankComponents[];
  try {
    data = await fetchAll((from, to) => admin.rpc("creator_ranking", { p_campaign: campaignId, p_since: since, p_until: until }).order("creator_id").range(from, to));
  } catch (error) {
    reportError("creator_ranking", error, { campaignId, since, until });
    throw new Error("No se ha podido calcular el ranking.");
  }
  return data.map((r) => scoreRow(r)).sort((a, b) => b.points - a.points || b.videos - a.videos);
}

/**
 * Caché de 5 minutos con la etiqueta "ranking" (revalidateTag("ranking") al aprobar vídeos o poner avisos). Un fallo
 * se lanza dentro de la caché para no guardarlo 5 minutos como una clasificación vacía: quien lo pinta usa
 * `rankingOrNull` y enseña un aviso.
 */
const cached = unstable_cache((campaignId: string | null, since: string | null, until: string | null) => compute(campaignId, since, until), ["creator-ranking-v3"], { revalidate: 300, tags: ["ranking"] });

/** El ranking o null si no se ha podido calcular (para enseñar un aviso en vez de una clasificación vacía). */
export async function rankingOrNull(p: Promise<RankRow[]>): Promise<RankRow[] | null> {
  try {
    return await p;
  } catch {
    return null;
  }
}

export const campaignRanking = (campaignId: string) => cached(campaignId, null, null);
export const quarterRanking = () => cached(null, madridQuarter().start.toISOString(), null);

/** Ranking final de un trimestre cerrado: la foto guardada o, si aún no existe, el cálculo en vivo de ese periodo. */
export async function closedQuarterRanking(q: Quarter = previousQuarter()): Promise<RankRow[]> {
  const { data } = await createAdminClient().from("ranking_snapshots").select("rows").eq("quarter", q.key).maybeSingle();
  if (data?.rows && Array.isArray(data.rows)) return data.rows as unknown as RankRow[];
  return cached(null, q.start.toISOString(), q.end.toISOString());
}

/** Guarda la foto del trimestre anterior si no existe (tarea programada). No se sobrescribe nunca. */
export async function snapshotPreviousQuarter(): Promise<{ quarter: string; saved: boolean; rows: number }> {
  const q = previousQuarter();
  const admin = createAdminClient();
  const { data: exists } = await admin.from("ranking_snapshots").select("quarter").eq("quarter", q.key).maybeSingle();
  if (exists) return { quarter: q.key, saved: false, rows: 0 };
  // Sin caché: la foto tiene que salir del cálculo en vivo (y si falla, la tarea falla y se reintenta).
  const rows = await compute(null, q.start.toISOString(), q.end.toISOString());
  const { error } = await admin.from("ranking_snapshots").insert({ quarter: q.key, starts_at: q.start.toISOString(), ends_at: q.end.toISOString(), rows: toJson(rows) });
  if (error && error.code !== "23505") throw new Error(error.message);
  return { quarter: q.key, saved: !error, rows: rows.length };
}
