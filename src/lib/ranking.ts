import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Ranking meritocrático: premia hacer bien el trabajo, no tener muchos seguidores.
 * Puntos por vídeo aprobado, por entregar a tiempo, por views relativas a tu media
 * (no absolutas), por campañas completadas; restan los avisos y penalizaciones.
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

function quarterStart(d = new Date()) {
  const q = Math.floor(d.getMonth() / 3) * 3;
  return new Date(d.getFullYear(), q, 1);
}

export function quarterLabel(d = new Date()) {
  const q = Math.floor(d.getMonth() / 3) + 1;
  return `Q${q} ${d.getFullYear()}`;
}

async function compute(filter: { campaignId?: string; since?: Date }): Promise<RankRow[]> {
  const admin = createAdminClient();
  let vq = admin.from("campaign_videos").select("creator_id, campaign_id, application_id, status, views, created_at, decided_at").eq("status", "approved");
  if (filter.campaignId) vq = vq.eq("campaign_id", filter.campaignId);
  if (filter.since) vq = vq.gte("decided_at", filter.since.toISOString());
  const { data: videos } = await vq;
  if (!videos?.length) return [];
  const creatorIds = [...new Set(videos.map((v) => v.creator_id))];
  const appIds = [...new Set(videos.map((v) => v.application_id).filter(Boolean))] as string[];
  let sq = admin.from("creator_strikes").select("creator_id, kind, created_at").in("creator_id", creatorIds);
  if (filter.campaignId) sq = sq.eq("campaign_id", filter.campaignId);
  if (filter.since) sq = sq.gte("created_at", filter.since.toISOString());
  const [{ data: creators }, { data: accounts }, { data: apps }, { data: strikes }, { data: campaigns }] = await Promise.all([
    admin.from("creators").select("user_id, display_name, avatar_url").in("user_id", creatorIds),
    admin.from("creator_accounts").select("creator_id, median_views_30d").in("creator_id", creatorIds),
    appIds.length ? admin.from("campaign_applications").select("id, deadline_at, creator_id, campaign_id").in("id", appIds) : Promise.resolve({ data: [] as { id: string; deadline_at: string | null; creator_id: string; campaign_id: string }[] }),
    sq,
    admin.from("campaigns").select("id, status").in("id", [...new Set(videos.map((v) => v.campaign_id))]),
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
  const median = (id: string) => Math.max(1, ...(accounts ?? []).filter((a) => a.creator_id === id).map((a) => a.median_views_30d ?? 0));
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
    if (v.views && v.views > 0) {
      const ratio = v.views / median(v.creator_id); // 1 = tu media; 2 = el doble
      const pts = Math.min(POINTS.views_ratio_max, Math.round(Math.max(0, ratio - 0.5) * 5));
      if (pts) add(r, "Views sobre tu media", pts);
    }
  }
  // Campañas terminadas con al menos un vídeo
  for (const r of rows.values()) {
    const done = new Set(videos.filter((v) => v.creator_id === r.creator_id && campaigns?.find((c) => c.id === v.campaign_id)?.status === "finished").map((v) => v.campaign_id));
    if (done.size) add(r, "Campañas completadas", done.size * POINTS.campaign_done);
    const st = (strikes ?? []).filter((x) => x.creator_id === r.creator_id);
    r.strikes = st.length;
    const w = st.filter((x) => x.kind === "warning").length;
    const pn = st.filter((x) => x.kind === "penalty").length;
    if (w) add(r, "Avisos", w * POINTS.warning);
    if (pn) add(r, "Penalizaciones", pn * POINTS.penalty);
    if (r.videos >= 3 && st.length === 0) add(r, "Racha sin incidencias", POINTS.streak_bonus * Math.floor(r.videos / 3));
  }
  return [...rows.values()].sort((a, b) => b.points - a.points || b.videos - a.videos);
}

export const campaignRanking = (campaignId: string) => compute({ campaignId });
export const quarterRanking = () => compute({ since: quarterStart() });
