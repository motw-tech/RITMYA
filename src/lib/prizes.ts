/**
 * Bolsa de premios por ranking (sustituye al bonus por vídeo). Las reglas que mueven dinero están en SQL
 * (20261105190400_bolsa_ranking.sql: campaign_prize_standings, campaign_prizes_wait y settle_campaign_prizes); aquí
 * están los mismos cálculos para enseñarlos y los textos.
 *
 *  · De la bolsa de cada campaña, prize_pool_pct % (5; reunión del 07/11/2026) queda reservado para premios; el resto paga los vídeos.
 *  · Al cerrar la campaña se premia al top 3 de creadores según las views a 7 días de su mejor vídeo en proporción a su
 *    media (views / media fijada al aceptarle): 1.º, 2.º y 3.º se llevan prize_first/second/third_pct % de la bolsa.
 *  · Desempate: publicó antes. Lo no adjudicado vuelve a la organización.
 */

export interface PrizeParams {
  prize_pool_pct: number;
  prize_first_pct: number;
  prize_second_pct: number;
  prize_third_pct: number;
}

/** Reparto (% de la bolsa por puesto) sin los puestos a 0 del final; vacío si no cuadra con el % de premios. */
export function prizeSplit(p: PrizeParams): number[] {
  const v = [p.prize_first_pct, p.prize_second_pct, p.prize_third_pct].map((x) => Math.max(0, x || 0));
  while (v.length && v[v.length - 1] === 0) v.pop();
  const pct = Math.max(0, Math.min(100, p.prize_pool_pct || 0));
  if (!pct || v.reduce((a, b) => a + b, 0) > pct + 0.001) return [];
  return v;
}

/** ¿El reparto suma exactamente el % de premios? (lo que exige Parámetros). */
export function prizeSplitAddsUp(p: PrizeParams): boolean {
  return Math.abs(p.prize_first_pct + p.prize_second_pct + p.prize_third_pct - p.prize_pool_pct) < 0.01;
}

/** Reserva de premios de una bolsa (floor, como SQL). null sin bolsa o sin premios. */
export function prizePoolCents(budgetCents: number | null | undefined, poolPct: number | null | undefined): number | null {
  if (budgetCents == null || !poolPct || poolPct <= 0) return null;
  return Math.floor((budgetCents * poolPct) / 100);
}

/** Premio de cada puesto en céntimos (floor(bolsa × % / 100), como SQL). */
export function prizeAmounts(budgetCents: number | null | undefined, split: readonly number[] | null | undefined): number[] {
  if (budgetCents == null || !split?.length) return [];
  return split.map((pct) => Math.floor((budgetCents * pct) / 100));
}

/** Lo que queda de la bolsa para pagar vídeos (la bolsa menos la reserva de premios). */
export function videosBudgetCents(budgetCents: number | null | undefined, poolPct: number | null | undefined): number | null {
  if (budgetCents == null) return null;
  return budgetCents - (prizePoolCents(budgetCents, poolPct) ?? 0);
}

export const placeLabel = (rank: number) => `${rank}.º`;

/** «1.º 2,5 % · 2.º 1,5 % · 3.º 1 %» o con importes si hay bolsa. */
export function prizeSplitText(split: readonly number[], budgetCents: number | null | undefined, money: (c: number) => string, pct: (n: number) => string): string {
  const amounts = prizeAmounts(budgetCents, split);
  return split.map((p, i) => `${placeLabel(i + 1)} ${amounts.length ? money(amounts[i]) : pct(p)}`).join(" · ");
}

/** Proporción de un vídeo respecto a la media del creador (null sin media). */
export function prizeRatio(views: number | null | undefined, median: number | null | undefined): number | null {
  if (!median || median <= 0) return null;
  return Math.max(0, views ?? 0) / median;
}

export interface StandingRow {
  rank: number;
  creator_id: string;
  name: string;
  avatar_url: string | null;
  video_id: string;
  views: number;
  median_views: number;
  ratio: number;
  published_at: string;
  measured: boolean;
  prize_cents: number;
}

/** Normaliza una fila de campaign_prize_standings (PostgREST devuelve numeric como número o texto). */
export function toStanding(r: Record<string, unknown>): StandingRow {
  return {
    rank: Number(r.rank),
    creator_id: String(r.creator_id),
    name: String(r.name ?? "Creador"),
    avatar_url: (r.avatar_url as string | null) ?? null,
    video_id: String(r.video_id),
    views: Number(r.views ?? 0),
    median_views: Number(r.median_views ?? 0),
    ratio: Number(r.ratio ?? 0),
    published_at: String(r.published_at),
    measured: !!r.measured,
    prize_cents: Number(r.prize_cents ?? 0),
  };
}

/** «2,4× su media» (una cifra decimal). */
export function ratioText(ratio: number): string {
  return `${new Intl.NumberFormat("es-ES", { maximumFractionDigits: 1, minimumFractionDigits: 1 }).format(ratio)}×`;
}

/** Por qué todavía no se han repartido los premios (campaign_prizes_wait). */
export const PRIZE_WAIT_TEXT: Record<string, string> = {
  open: "Se reparten al cerrar la campaña, con las views a 7 días de cada vídeo.",
  videos_in_review: "Campaña terminada: quedan vídeos en revisión. Los premios se reparten cuando se decidan.",
  awaiting_publication: "Campaña terminada: quedan vídeos aprobados por publicar. Los premios se reparten cuando se publiquen o venza su plazo.",
  awaiting_measure: "Campaña terminada: esperamos a que los últimos vídeos cumplan 7 días publicados para medirlos y repartir los premios.",
};

/** Días que faltan para la medida de 7 días de un vídeo (0 si ya toca). */
export function daysToMeasure(publishedAt: string | null | undefined, now = Date.now()): number | null {
  if (!publishedAt) return null;
  return Math.max(0, Math.ceil((new Date(publishedAt).getTime() + 7 * 86_400_000 - now) / 86_400_000));
}

/** ¿Vídeo sin su medida de 7 días cuando ya debería tenerla? (misma regla que admin_prize_unmeasured: día 7 + 1). */
export function prizeUnmeasured(v: { measured: boolean; published_at: string | null }, now = Date.now()): boolean {
  if (v.measured || !v.published_at) return false;
  return now >= new Date(v.published_at).getTime() + 8 * 86_400_000;
}
