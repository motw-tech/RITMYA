import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { prizeAmounts, prizePoolCents, toStanding, type StandingRow } from "@/lib/prizes";
import { getCampaignFlow } from "@/lib/campaign-settings";

export interface PrizeWinner {
  rank: number;
  creator_id: string;
  name: string;
  video_id: string | null;
  views_7d: number;
  median_views: number;
  ratio: number;
  amount_cents: number;
}

export interface CampaignPrizeInfo {
  /** % de la bolsa para premios y reparto por puesto (los de la campaña). */
  poolPct: number;
  split: number[];
  /** Lo que se reparte (null sin bolsa). */
  poolCents: number | null;
  amounts: number[];
  settledAt: string | null;
  /** Cuándo terminó la campaña (null si sigue abierta). */
  finishedAt: string | null;
  awardedCents: number | null;
  releasedCents: number | null;
  note: string | null;
  noBalanceSince: string | null;
  /** Por qué aún no se ha repartido (campaign_prizes_wait); null si ya se puede o ya está repartido. */
  wait: string | null;
  /** Ranking provisional (o el que se usaría hoy). Vacío una vez repartido: entonces cuentan `winners`. */
  standings: StandingRow[];
  winners: PrizeWinner[];
  /** Mínimo para entrar en el ranking (× la media) y días tras el cierre para repartirlo (Parámetros). */
  minRatio: number;
  settleDays: number;
}

type CampaignPrizeCols = {
  id: string;
  budget_cents: number | null;
  prize_pool_pct: number | null;
  prize_split: number[] | null;
  prizes_settled_at: string | null;
  prizes_awarded_cents: number | null;
  prizes_released_cents: number | null;
  prizes_note: string | null;
  prizes_no_balance_at: string | null;
};

/**
 * Bolsa de premios de una campaña para las fichas (creador, organización y admin). null si la campaña es del sistema
 * anterior (bonus por vídeo) o no reparte premios. Quien llama ya ha comprobado el acceso a la campaña. Lanza si una
 * lectura falla (la página enseña su error en vez de un ranking vacío).
 */
export async function campaignPrizeInfo(c: CampaignPrizeCols): Promise<CampaignPrizeInfo | null> {
  const poolPct = Number(c.prize_pool_pct ?? 0);
  if (!poolPct) return null;
  const split = (c.prize_split ?? []).map(Number);
  const admin = createAdminClient();
  const settled = !!c.prizes_settled_at;
  const [standingsRes, waitRes, winnersRes, finishedRes, flow] = await Promise.all([
    settled ? Promise.resolve({ data: [], error: null }) : admin.rpc("campaign_prize_standings", { p_campaign: c.id, p_final: false }),
    settled ? Promise.resolve({ data: null, error: null }) : admin.rpc("campaign_prizes_wait", { p_campaign: c.id }),
    settled ? admin.from("campaign_prizes").select("rank, creator_id, video_id, views_7d, median_views, ratio, amount_cents").eq("campaign_id", c.id).order("rank") : Promise.resolve({ data: [], error: null }),
    admin.from("campaigns").select("finished_at").eq("id", c.id).maybeSingle(),
    getCampaignFlow(),
  ]);
  const err = standingsRes.error ?? waitRes.error ?? winnersRes.error ?? finishedRes.error;
  if (err) throw new Error(err.message);
  const prizeRows = (winnersRes.data ?? []) as { rank: number; creator_id: string; video_id: string | null; views_7d: number; median_views: number; ratio: number; amount_cents: number }[];
  let names = new Map<string, string>();
  if (prizeRows.length) {
    const { data, error } = await admin.from("creators").select("user_id, display_name").in("user_id", prizeRows.map((w) => w.creator_id));
    if (error) throw new Error(error.message);
    names = new Map((data ?? []).map((x) => [x.user_id, x.display_name ?? "Creador"]));
  }
  return {
    poolPct,
    split,
    poolCents: prizePoolCents(c.budget_cents, poolPct),
    amounts: prizeAmounts(c.budget_cents, split),
    settledAt: c.prizes_settled_at,
    finishedAt: finishedRes.data?.finished_at ?? null,
    awardedCents: c.prizes_awarded_cents,
    releasedCents: c.prizes_released_cents,
    note: c.prizes_note,
    noBalanceSince: c.prizes_no_balance_at,
    wait: (waitRes.data as string | null) ?? null,
    standings: ((standingsRes.data ?? []) as Record<string, unknown>[]).map(toStanding),
    winners: prizeRows.map((w) => ({ ...w, ratio: Number(w.ratio), views_7d: Number(w.views_7d), median_views: Number(w.median_views), name: names.get(w.creator_id) ?? "Creador" })),
    minRatio: flow.prize_min_ratio,
    settleDays: flow.prize_settle_days,
  };
}

/** «Marta» → «M****»: el ranking que ven los creadores es anónimo (reunión del 07/11/2026). */
export const maskName = (name: string | null | undefined) => `${(name ?? "").trim().charAt(0).toUpperCase() || "*"}****`;

/**
 * Bolsa de premios tal como la ve un creador: los demás puestos sin nombre (con asteriscos) ni identificador; el suyo,
 * tal cual, para que sepa dónde está. Se hace en el servidor para que los nombres no lleguen al navegador.
 */
export function anonymizePrizeInfo(info: CampaignPrizeInfo, meId: string): CampaignPrizeInfo {
  return {
    ...info,
    standings: info.standings.map((r, i) => (r.creator_id === meId ? r : { ...r, creator_id: `anon-${i}`, name: maskName(r.name), avatar_url: null, video_id: "" })),
    winners: info.winners.map((r, i) => (r.creator_id === meId ? r : { ...r, creator_id: `anon-w${i}`, name: maskName(r.name), video_id: null })),
  };
}
