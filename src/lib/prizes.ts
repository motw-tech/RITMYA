/**
 * Bolsa de premios por ranking (sustituye al bonus por vídeo). Las reglas que mueven dinero están en SQL
 * (20261105190400_bolsa_ranking.sql: campaign_prize_standings, campaign_prizes_wait y settle_campaign_prizes); aquí
 * están los mismos cálculos para enseñarlos y los textos.
 *
 *  · De la bolsa de cada campaña, prize_pool_pct % (5; reunión del 07/11/2026) queda reservado para premios; el resto paga los vídeos.
 *  · Al cerrar la campaña se premia al top 3 de creadores según las views al cerrarla de su mejor vídeo en proporción a
 *    su media (views / media fijada al aceptarle; 20261109100000_premios_al_cierre.sql): 1.º, 2.º y 3.º se llevan prize_first/second/third_pct % de la bolsa.
 *  · Desempate: publicó antes. Lo no adjudicado vuelve a la organización.
 *  · Solo entran los vídeos con al menos prize_min_ratio × la media (1,1; C5/A6 de la auditoría de Joan, 06/12/2026):
 *    un vídeo con 0 views o por debajo de lo normal del creador no se premia aunque quede entre los 3 primeros.
 *  · El ranking se cierra prize_settle_days (3) días después del cierre de la campaña, con las views de ese momento
 *    (campaign_prizes_wait; 20261208100000_reglas_campana_precio.sql).
 */

/** Valores por defecto de prize_min_ratio y prize_settle_days (Admin → Parámetros; campaign-settings.ts). */
export const DEFAULT_PRIZE_MIN_RATIO = 1.1;
export const DEFAULT_PRIZE_SETTLE_DAYS = 3;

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

/**
 * ¿Entra en el ranking? Al menos `minRatio` × su media (como campaign_prize_standings: ratio redondeado a 4 decimales
 * ≥ mínimo) y nunca con 0 views. Sin media, no.
 */
export function prizeQualifies(ratio: number | null | undefined, minRatio = DEFAULT_PRIZE_MIN_RATIO): boolean {
  if (ratio == null || !Number.isFinite(ratio) || ratio <= 0) return false;
  return Math.round(ratio * 10_000) / 10_000 >= minRatio;
}

/** «Solo puntúan los vídeos con al menos 1,1× la mediana de views de su creador.» (vacío si no hay mínimo). */
export function prizeRuleText(minRatio = DEFAULT_PRIZE_MIN_RATIO): string {
  return minRatio > 0 ? `Solo puntúan los vídeos con al menos ${ratioText(minRatio)} la mediana de views de su creador.` : "";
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

/**
 * «1,65× su media», siempre con dos decimales (A6b de la auditoría de Joan: 27.500 / 16.660 = 1,65×; con una cifra se
 * leía 1,7× o, con el mínimo, 1,1× aunque el vídeo hiciera 1,14×).
 */
export function ratioText(ratio: number): string {
  return `${new Intl.NumberFormat("es-ES", { maximumFractionDigits: 2, minimumFractionDigits: 2 }).format(ratio)}×`;
}

/**
 * La medida de los premios en una frase: «a los 3 días del cierre» (prize_settle_days). Es la misma en el tablero, el
 * informe y el reparto (A6c de la auditoría de Joan: había «al cerrar», «a 7 días» y las de ahora).
 */
export function prizeCloseText(settleDays = DEFAULT_PRIZE_SETTLE_DAYS): string {
  return settleDays === 1 ? "a 1 día del cierre" : `a los ${settleDays} días del cierre`;
}

/** Por qué todavía no se han repartido los premios (campaign_prizes_wait), con los días de Parámetros. */
export function prizeWaitText(wait: string | null | undefined, settleDays = DEFAULT_PRIZE_SETTLE_DAYS): string | null {
  const days = settleDays === 1 ? "1 día" : `${settleDays} días`;
  const texts: Record<string, string> = {
    open: `Se reparten ${days} después de cerrar la campaña, con las views de cada vídeo en ese momento.`,
    videos_in_review: "Campaña terminada: quedan vídeos en revisión. Los premios se reparten cuando se decidan.",
    awaiting_publication: "Campaña terminada: quedan vídeos aprobados por publicar. Los premios se reparten cuando se publiquen o venza su plazo.",
    awaiting_measure: `Campaña terminada: los premios se reparten ${days} después del cierre, con las views de cada vídeo en ese momento.`,
  };
  return wait ? (texts[wait] ?? null) : null;
}

/** Textos con los días por defecto (para quien no tiene los de Parámetros a mano). */
export const PRIZE_WAIT_TEXT: Record<string, string> = Object.fromEntries(["open", "videos_in_review", "awaiting_publication", "awaiting_measure"].map((k) => [k, prizeWaitText(k) ?? ""]));

/** ¿Vídeo sin medir después del cierre cuando ya debería estarlo? (misma regla que admin_prize_unmeasured: cierre + 1 día). */
export function prizeUnmeasured(v: { measured: boolean }, finishedAt: string | null | undefined, now = Date.now()): boolean {
  if (v.measured || !finishedAt) return false;
  return now >= new Date(finishedAt).getTime() + 86_400_000;
}
