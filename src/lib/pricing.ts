/**
 * Precio sugerido por vídeo a partir de las views de los últimos 30 días.
 * Regla (documento de especificación, sección "Reglas de negocio"):
 *  - mediana de views de los vídeos de los últimos 30 días (no la media);
 *  - si hay menos de `min_videos`, se usan los últimos `min_videos` aunque sean más antiguos;
 *  - si ni así se llega, el precio queda sin verificar;
 *  - precio = mediana × cpm / 1000, redondeado a múltiplos de `round_to`, entre min y max.
 */
export interface PricingParams {
  cpm_eur: number;
  min_eur: number;
  max_eur: number;
  round_to_eur: number;
  min_videos: number;
  creator_min_pct: number;
  creator_max_pct: number;
}

export const DEFAULT_PRICING: PricingParams = {
  cpm_eur: 5,
  min_eur: 30,
  max_eur: 1500,
  round_to_eur: 5,
  min_videos: 8,
  creator_min_pct: 50,
  creator_max_pct: 200,
};

export interface VideoStat {
  views: number;
  publishedAt: Date;
}

export interface MetricsSummary {
  videos30d: number;
  videosUsed: number;
  medianViews: number;
  meanViews: number;
  verified: boolean; // false si no hay vídeos suficientes
}

export function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? Math.round((sorted[mid - 1] + sorted[mid]) / 2) : sorted[mid];
}

export function summarizeVideos(videos: VideoStat[], params: PricingParams = DEFAULT_PRICING, now = new Date()): MetricsSummary {
  const sorted = [...videos].sort((a, b) => b.publishedAt.getTime() - a.publishedAt.getTime());
  const cutoff = now.getTime() - 30 * 24 * 3600 * 1000;
  const last30 = sorted.filter((v) => v.publishedAt.getTime() >= cutoff);
  const used = last30.length >= params.min_videos ? last30 : sorted.slice(0, params.min_videos);
  const views = used.map((v) => v.views);
  const mean = views.length ? Math.round(views.reduce((a, b) => a + b, 0) / views.length) : 0;
  return {
    videos30d: last30.length,
    videosUsed: used.length,
    medianViews: median(views),
    meanViews: mean,
    verified: used.length >= params.min_videos,
  };
}

/** Precio sugerido en céntimos. Devuelve null si las métricas no están verificadas. */
export function suggestedPriceCents(medianViews: number, verified: boolean, params: PricingParams = DEFAULT_PRICING): number | null {
  if (!verified || medianViews <= 0) return null;
  const raw = (medianViews / 1000) * params.cpm_eur;
  const rounded = Math.round(raw / params.round_to_eur) * params.round_to_eur;
  const clamped = Math.min(params.max_eur, Math.max(params.min_eur, rounded));
  return clamped * 100;
}

/** Límites entre los que el creador puede fijar su precio. */
export function creatorPriceBounds(suggestedCents: number, params: PricingParams = DEFAULT_PRICING) {
  return {
    minCents: Math.round((suggestedCents * params.creator_min_pct) / 100),
    maxCents: Math.round((suggestedCents * params.creator_max_pct) / 100),
  };
}

export function formatEur(cents: number | null | undefined): string {
  if (cents == null) return "—";
  return new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR", maximumFractionDigits: 0 }).format(cents / 100);
}

export function formatNumber(n: number | null | undefined): string {
  if (n == null) return "—";
  return new Intl.NumberFormat("es-ES").format(n);
}
