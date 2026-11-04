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
  /** Factor por país de la audiencia principal (1 = España). */
  audience_factors: Record<string, number>;
}

/** Países de audiencia que puede elegir el creador (código → nombre). "OT_LATAM" y "OT" son cajones de sastre. */
export const AUDIENCE_COUNTRIES: [string, string][] = [
  ["ES", "España"],
  ["US", "Estados Unidos"],
  ["MX", "México"],
  ["AR", "Argentina"],
  ["CO", "Colombia"],
  ["CL", "Chile"],
  ["PE", "Perú"],
  ["EC", "Ecuador"],
  ["VE", "Venezuela"],
  ["UY", "Uruguay"],
  ["DO", "Rep. Dominicana"],
  ["PT", "Portugal"],
  ["IT", "Italia"],
  ["FR", "Francia"],
  ["DE", "Alemania"],
  ["GB", "Reino Unido"],
  ["OT_LATAM", "Otro país de Latinoamérica"],
  ["OT_EU", "Otro país de Europa"],
  ["OT", "Otro / mezcla mundial"],
];

export const DEFAULT_AUDIENCE_FACTORS: Record<string, number> = {
  ES: 1, US: 1.2, MX: 0.6, AR: 0.45, CO: 0.5, CL: 0.6, PE: 0.45, EC: 0.45, VE: 0.35, UY: 0.6, DO: 0.45, PT: 0.8, IT: 0.9, FR: 1, DE: 1, GB: 1.1, OT_LATAM: 0.5, OT_EU: 0.9, OT: 0.5,
};

export const audienceFactor = (country: string | null | undefined, params: PricingParams = DEFAULT_PRICING): number => {
  const f = params.audience_factors?.[country ?? "ES"];
  return typeof f === "number" && f > 0 ? f : 1;
};

export const DEFAULT_PRICING: PricingParams = {
  cpm_eur: 5,
  min_eur: 30,
  max_eur: 1500,
  round_to_eur: 5,
  min_videos: 8,
  creator_min_pct: 50,
  creator_max_pct: 200,
  audience_factors: DEFAULT_AUDIENCE_FACTORS,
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
export function suggestedPriceCents(medianViews: number, verified: boolean, params: PricingParams = DEFAULT_PRICING, factor = 1): number | null {
  if (!verified || medianViews <= 0) return null;
  const raw = (medianViews / 1000) * params.cpm_eur * factor;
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

/** Importe redondeado al euro: solo para precios orientativos y textos de marketing. */
export function formatEur(cents: number | null | undefined): string {
  if (cents == null) return "—";
  return new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR", maximumFractionDigits: 0 }).format(cents / 100);
}

/**
 * Importe exacto con céntimos (184,50 €): saldos, cobros, movimientos, cargos y facturas.
 * Las cantidades redondas se muestran sin decimales (200 €) para no recargar las tablas.
 */
export function formatMoney(cents: number | null | undefined): string {
  if (cents == null) return "—";
  const exact = cents % 100 !== 0;
  return new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR", minimumFractionDigits: exact ? 2 : 0, maximumFractionDigits: 2, useGrouping: true }).format(cents / 100);
}

export function formatNumber(n: number | null | undefined): string {
  if (n == null) return "—";
  return new Intl.NumberFormat("es-ES").format(n);
}

/**
 * Rango de propuesta de un creador en una campaña: su mínimo/máximo según views
 * (creator_min_pct–creator_max_pct del sugerido), acotado por la orientación de la campaña si existe.
 * Sin cifras verificadas: entre 10 y 50 € (o la orientación de la campaña).
 */
export function proposalRange(suggestedCents: number | null, campaignMin: number | null, campaignMax: number | null, params: PricingParams = DEFAULT_PRICING) {
  let min = 1000;
  let max = 5000;
  let suggested = 2500;
  if (suggestedCents && suggestedCents > 0) {
    const b = creatorPriceBounds(suggestedCents, params);
    min = Math.max(500, b.minCents);
    max = Math.max(min + 500, b.maxCents);
    suggested = suggestedCents;
  }
  if (campaignMin != null) min = Math.max(min, campaignMin);
  if (campaignMax != null) max = Math.max(min, Math.min(max, campaignMax));
  if (max < min) max = min;
  suggested = Math.min(max, Math.max(min, suggested));
  // Redondeo a 1 €
  const r = (c: number) => Math.round(c / 100) * 100;
  return { minCents: r(min), maxCents: r(max), suggestedCents: r(suggested) };
}
