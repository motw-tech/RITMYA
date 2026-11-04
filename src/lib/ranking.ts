import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { madridQuarter, previousQuarter, streakCount, viewsPoints, type Quarter, type StreakEvent } from "@/lib/ranking-rules";
import { toJson } from "@/lib/db";

/**
 * Ranking meritocrático: premia hacer bien el trabajo, no tener muchos seguidores.
 * Puntos por vídeo aprobado, por entregar a tiempo, por views relativas a tu media
 * (no absolutas), por campañas completadas; restan los avisos y penalizaciones.
 * Trimestres en hora de Madrid; al cerrar cada trimestre se guarda la foto (ranking_snapshots) para que el
 * resultado premiado no cambie después (#117, #222).
 */
export const POINTS = {
  approved_video: 10, // cada vídeo aprobado
  on_time: 5, // primer vídeo dentro del plazo
  campaign_done: 8, // campaña terminada con al menos 1 vídeo aprobado
  views_ratio_max: 15, // hasta 15 puntos por superar tu media (ratio views del vídeo / mediana del creador)
  warning: -10,
  penalty: -25,
  streak_bonus: 5, // 3 vídeos aprobados seguidos sin incidencias
};

export interface RankRow {
  creator_id: string;
  name: string;
  avatar: string | null;
  points: number;
  videos: number;
  on_time: number;
  strikes: number;
  breakdown: Record<string, number>;
}

export function quarterLabel(d = new Date()) {
  return madridQuarter(d).label;
}

async function compute(filter: { campaignId?: string; since?: Date; until?: Date }): Promise<RankRow[]> {
  const admin = createAdminClient();
  let vq = admin.from("campaign_videos").select("creator_id, campaign_id, application_id, status, views, views_30d, created_at, decided_at").eq("status", "approved");
  if (filter.campaignId) vq = vq.eq("campaign_id", filter.campaignId);
  if (filter.since) vq = vq.gte("decided_at", filter.since.toISOString());
  if (filter.until) vq = vq.lt("decided_at", filter.until.toISOString());
  const { data: videos } = await vq;
  if (!videos?.length) return [];
  const creatorIds = [...new Set(videos.map((v) => v.creator_id))];
  const appIds = [...new Set(videos.map((v) => v.application_id).filter(Boolean))] as string[];
  let sq = admin.from("creator_strikes").select("creator_id, kind, created_at").in("creator_id", creatorIds);
  if (filter.campaignId) sq = sq.eq("campaign_id", filter.campaignId);
  if (filter.since) sq = sq.gte("created_at", filter.since.toISOString());
  if (filter.until) sq = sq.lt("created_at", filter.until.toISOString());
  // Incidencias para la racha: borradores con cambios pedidos o rechazados en el periodo.
  let iq = admin.from("campaign_videos").select("creator_id, decided_at, updated_at").in("creator_id", creatorIds).in("status", ["changes_requested", "rejected"]);
  if (filter.campaignId) iq = iq.eq("campaign_id", filter.campaignId);
  if (filter.since) iq = iq.gte("updated_at", filter.since.toISOString());
  if (filter.until) iq = iq.lt("updated_at", filter.until.toISOString());
  const [{ data: creators }, { data: accounts }, { data: apps }, { data: strikes }, { data: campaigns }, { data: incidents }] = await Promise.all([
    admin.from("creators").select("user_id, display_name, avatar_url").in("user_id", creatorIds),
    admin.from("creator_accounts").select("creator_id, platform, link_status, median_views_30d").in("creator_id", creatorIds),
    appIds.length
      ? admin.from("campaign_applications").select("id, deadline_at, creator_id, campaign_id, bonus_median_views").in("id", appIds)
      : Promise.resolve({ data: [] as { id: string; deadline_at: string | null; creator_id: string; campaign_id: string; bonus_median_views: number | null }[] }),
    sq,
    admin.from("campaigns").select("id, status").in("id", [...new Set(videos.map((v) => v.campaign_id))]),
    iq,
  ]);
  const rows = new Map<string, RankRow>();
  const row = (id: string) => {
    if (!rows.has(id)) {
      const c = creators?.find((x) => x.user_id === id);
      rows.set(id, { creator_id: id, name: c?.display_name ?? "Creador", avatar: c?.avatar_url ?? null, points: 0, videos: 0, on_time: 0, strikes: 0, breakdown: {} });
    }
    return rows.get(id)!;
  };
  const add = (r: RankRow, k: string, p: number) => {
    r.points += p;
    r.breakdown[k] = (r.breakdown[k] ?? 0) + p;
  };
  // Mediana de referencia: la fijada al aceptar la propuesta o, si no, la de la cuenta VINCULADA (TikTok primero).
  // Las cifras escritas a mano (cuentas sin vincular) no cuentan.
  const median = (creatorId: string, appId: string | null) => {
    const frozen = apps?.find((a) => a.id === appId)?.bonus_median_views;
    if (frozen) return frozen;
    const linked = (accounts ?? []).filter((a) => a.creator_id === creatorId && a.link_status === "linked" && (a.median_views_30d ?? 0) > 0);
    return (linked.find((a) => a.platform === "tiktok") ?? linked[0])?.median_views_30d ?? null;
  };
  const firstByApp = new Map<string, string>(); // application → fecha del primer vídeo
  for (const v of [...videos].sort((a, b) => a.created_at.localeCompare(b.created_at))) {
    const r = row(v.creator_id);
    r.videos += 1;
    add(r, "Vídeos aprobados", POINTS.approved_video);
    if (v.application_id && !firstByApp.has(v.application_id)) {
      firstByApp.set(v.application_id, v.created_at);
      const app = apps?.find((a) => a.id === v.application_id);
      if (app?.deadline_at && new Date(v.created_at) <= new Date(app.deadline_at)) {
        r.on_time += 1;
        add(r, "Entregas a tiempo", POINTS.on_time);
      }
    }
    // Views a 30 días si ya se han medido; si no, las últimas medidas.
    const pts = viewsPoints(v.views_30d ?? v.views, median(v.creator_id, v.application_id), POINTS.views_ratio_max);
    if (pts) add(r, "Views sobre tu media", pts);
  }
  for (const r of rows.values()) {
    // Campañas terminadas con al menos un vídeo
    const done = new Set(videos.filter((v) => v.creator_id === r.creator_id && campaigns?.find((c) => c.id === v.campaign_id)?.status === "finished").map((v) => v.campaign_id));
    if (done.size) add(r, "Campañas completadas", done.size * POINTS.campaign_done);
    const st = (strikes ?? []).filter((x) => x.creator_id === r.creator_id);
    r.strikes = st.length;
    const w = st.filter((x) => x.kind === "warning").length;
    const pn = st.filter((x) => x.kind === "penalty").length;
    if (w) add(r, "Avisos", w * POINTS.warning);
    if (pn) add(r, "Penalizaciones", pn * POINTS.penalty);
    // Racha real: vídeos aprobados seguidos (por fecha de aprobación) sin cambios pedidos, rechazos ni avisos entre medias.
    const events: StreakEvent[] = [
      ...videos.filter((v) => v.creator_id === r.creator_id && v.decided_at).map((v) => ({ at: v.decided_at!, kind: "approved" as const })),
      ...(incidents ?? []).filter((x) => x.creator_id === r.creator_id).map((x) => ({ at: x.decided_at ?? x.updated_at, kind: "incident" as const })),
      ...st.map((x) => ({ at: x.created_at, kind: "incident" as const })),
    ];
    const streaks = streakCount(events);
    if (streaks) add(r, "Racha sin incidencias", POINTS.streak_bonus * streaks);
  }
  return [...rows.values()].sort((a, b) => b.points - a.points || b.videos - a.videos);
}

export const campaignRanking = (campaignId: string) => compute({ campaignId });
export const quarterRanking = () => compute({ since: madridQuarter().start });

/** Ranking final de un trimestre cerrado: la foto guardada o, si aún no existe, el cálculo en vivo de ese periodo. */
export async function closedQuarterRanking(q: Quarter = previousQuarter()): Promise<RankRow[]> {
  const { data } = await createAdminClient().from("ranking_snapshots").select("rows").eq("quarter", q.key).maybeSingle();
  if (data?.rows && Array.isArray(data.rows)) return data.rows as unknown as RankRow[];
  return compute({ since: q.start, until: q.end });
}

/** Guarda la foto del trimestre anterior si no existe (tarea programada). No se sobrescribe nunca. */
export async function snapshotPreviousQuarter(): Promise<{ quarter: string; saved: boolean; rows: number }> {
  const q = previousQuarter();
  const admin = createAdminClient();
  const { data: exists } = await admin.from("ranking_snapshots").select("quarter").eq("quarter", q.key).maybeSingle();
  if (exists) return { quarter: q.key, saved: false, rows: 0 };
  const rows = await compute({ since: q.start, until: q.end });
  const { error } = await admin.from("ranking_snapshots").insert({ quarter: q.key, starts_at: q.start.toISOString(), ends_at: q.end.toISOString(), rows: toJson(rows) });
  if (error && error.code !== "23505") throw new Error(error.message);
  return { quarter: q.key, saved: !error, rows: rows.length };
}
