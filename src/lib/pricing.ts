/**
 * Precio sugerido por vídeo a partir de las views de los últimos 30 días (reunión del 16/11/2026; del 09/11 al 16/11,
 * 6 meses). Regla (documento de especificación, sección "Reglas de negocio"):
 *  - mediana de views de los vídeos de los últimos 30 días (no la media: los vídeos que se disparan o se hunden no la mueven);
 *  - solo cuentan los vídeos con canción y que no son publicidad (16/11/2026), si hay al menos `min_videos`;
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
  /** CPM por formato por defecto (13/11/2026): lo que propone el formulario al publicar una campaña (€ por 1.000 views). */
  cpm_photo_trend: number;
  cpm_lipsync: number;
  cpm_dance_trend: number;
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

/**
 * Sin factor por país desde el 19/11/2026 (rangos por tramos del Excel, 20261119120000_cpm_por_tramos.sql): todos × 1.
 * Del 09/11 al 19/11, España × 1 y cualquier otro país × 0,5. Desde el 06/12/2026 (AD6 de la auditoría de Joan) ya no
 * se puede cambiar en Parámetros ni se pregunta en el alta: la audiencia es informativa y no toca el precio.
 */
export const DEFAULT_AUDIENCE_FACTORS: Record<string, number> = Object.fromEntries(AUDIENCE_COUNTRIES.map(([code]) => [code, 1]));

/** Siempre 1 (AD6): se conserva la firma para no cambiar las llamadas. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export const audienceFactor = (_country?: string | null, _params?: PricingParams): number => 1;

/**
 * Precio fiel a las views (11/11/2026): mediana × 1 € por cada 1.000 views, redondeado al euro, con un mínimo de 10 €
 * (lo que da la mediana mínima para entrar, 10.000 views). El rango del creador es ×0,4 y ×1,4 de ese precio: CPM 0,40–1,40
 * (reunión del 13/11/2026; con 10.000 views, de 4 a 14 €).
 */
export const DEFAULT_PRICING: PricingParams = {
  cpm_eur: 1,
  min_eur: 10,
  max_eur: 1500,
  round_to_eur: 1,
  min_videos: 8,
  creator_min_pct: 40,
  creator_max_pct: 140,
  cpm_photo_trend: 0.7,
  cpm_lipsync: 0.8,
  cpm_dance_trend: 0.9,
  audience_factors: DEFAULT_AUDIENCE_FACTORS,
};

export interface VideoStat {
  views: number;
  publishedAt: Date;
  /** Lleva una canción reconocida (Chartex: song_name). Sin dato (otras redes), cuenta. */
  song?: boolean;
  /** Publicidad o colaboración pagada (#ad, #publi… en la descripción): no cuenta. */
  ad?: boolean;
}

export interface MetricsSummary {
  videos30d: number;
  videosUsed: number;
  medianViews: number;
  meanViews: number;
  /** Medida con vídeos suficientes (false si no los hay). No significa "vinculada" (#32). */
  verified: boolean;
}

export function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? Math.round((sorted[mid - 1] + sorted[mid]) / 2) : sorted[mid];
}

/** Ventana de vídeos para la mediana de views: 30 días (reunión del 16/11/2026). */
export const PRICE_WINDOW_DAYS = 30;

/** Cuenta para la mediana: con canción (o sin dato) y sin publicidad. */
export const countsForMedian = (v: VideoStat) => v.song !== false && !v.ad;

export function summarizeVideos(videos: VideoStat[], params: PricingParams = DEFAULT_PRICING, now = new Date()): MetricsSummary {
  const all = [...videos].sort((a, b) => b.publishedAt.getTime() - a.publishedAt.getTime());
  // Solo vídeos con canción y sin publicidad (16/11/2026); si no llegan al mínimo de vídeos, todos, para no dejar
  // sin precio a quien casi nunca usa canciones.
  const eligible = all.filter(countsForMedian);
  const sorted = eligible.length >= params.min_videos ? eligible : all;
  const cutoff = now.getTime() - PRICE_WINDOW_DAYS * 24 * 3600 * 1000;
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

/**
 * Mínimo por vídeo de un creador (16/11/2026): CPM 0,40 sobre su mediana de views (cpm_eur × creator_min_pct %), al euro
 * hacia arriba y como poco 1 €. Es el suelo de las contraofertas; misma regla que creator_min_price_cents en SQL. null
 * sin mediana.
 */
export function creatorMinCents(medianViews: number | null | undefined, params: Pick<PricingParams, "cpm_eur" | "creator_min_pct"> = DEFAULT_PRICING): number | null {
  if (!medianViews || medianViews <= 0) return null;
  const eur = Math.ceil(Math.round(((medianViews / 1000) * params.cpm_eur * params.creator_min_pct) / 100 * 1e6) / 1e6);
  return Math.max(1, eur) * 100;
}

/** Límites entre los que el creador puede fijar su precio. */
export function creatorPriceBounds(suggestedCents: number, params: PricingParams = DEFAULT_PRICING) {
  return {
    minCents: Math.round((suggestedCents * params.creator_min_pct) / 100),
    maxCents: Math.round((suggestedCents * params.creator_max_pct) / 100),
  };
}

/**
 * Separador de miles siempre (#auditoría I11): en es-ES el modo por defecto no agrupa números de 4 cifras («2500 €»).
 * Los navegadores sin Intl.NumberFormat v3 lo leen como `true`.
 */
const GROUPING = { useGrouping: "always" } as const;

/** Importe redondeado al euro: solo para precios orientativos y textos de marketing. */
export function formatEur(cents: number | null | undefined): string {
  if (cents == null) return "—";
  return new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR", maximumFractionDigits: 0, ...GROUPING }).format(cents / 100);
}

/**
 * Importe exacto con céntimos (184,50 €): saldos, cobros, movimientos, cargos y facturas.
 * Las cantidades redondas se muestran sin decimales (200 €) para no recargar las tablas.
 */
export function formatMoney(cents: number | null | undefined): string {
  if (cents == null) return "—";
  const exact = cents % 100 !== 0;
  return new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR", minimumFractionDigits: exact ? 2 : 0, maximumFractionDigits: 2, ...GROUPING }).format(cents / 100);
}

/**
 * Horquilla de CPM para estimar las views del presupuesto TOTAL de una campaña (16/11/2026; antes, con + 0,10): los
 * creadores cobran entre CPM 0,50 (fotos 0,70 − 0,20) y 1,10 (baile 0,90 + 0,20), y a vídeos va el 75 % del total (20 %
 * de servicio y 5 % de premios): sobre el total, entre 0,67 € y 1,47 € por cada 1.000 views.
 */
export const VIEWS_CPM = { min: 0.67, max: 1.47 };

/** Views estimadas de un presupuesto total en céntimos: con el CPM más alto (mínimo) y con el más bajo (máximo). */
export function estimatedViews(budgetCents: number | null): { min: number; max: number } | null {
  if (budgetCents == null || !Number.isFinite(budgetCents) || budgetCents <= 0) return null;
  const eur = budgetCents / 100;
  return { min: Math.round((eur / VIEWS_CPM.max) * 1000), max: Math.round((eur / VIEWS_CPM.min) * 1000) };
}

export function formatNumber(n: number | null | undefined): string {
  if (n == null) return "—";
  return new Intl.NumberFormat("es-ES", GROUPING).format(n);
}

/* ---------- Precio del creador: una sola implementación para el asistente, Mi cuenta y el servidor (#112) ---------- */

/** Lo que hace falta de una cuenta para el precio (fila de creator_accounts o lo que devuelve el asistente). */
export interface PricedAccount {
  platform: string;
  median_views_30d: number | null;
  /** Medida automáticamente con vídeos suficientes (no "vinculada"). Las cifras escritas a mano no cuentan (#100). */
  verified: boolean;
  link_status?: string | null;
}

const PRODUCT_PLATFORMS = ["tiktok", "instagram", "youtube"];
/** Puede dar precio: red del producto, medida automáticamente y con views. */
const measurable = (a: PricedAccount) => PRODUCT_PLATFORMS.includes(a.platform) && a.verified && (a.median_views_30d ?? 0) > 0;

/**
 * Cuenta principal para el precio: la medida con más views. Con `linkedOnly`, solo las vinculadas (código en la bio):
 * el sugerido que limita las propuestas solo se fía de cuentas demostradas (#32). A igualdad, TikTok primero.
 */
export function pickPrimaryAccount<T extends PricedAccount>(accounts: T[], opts: { linkedOnly?: boolean; platform?: string } = {}): T | null {
  const pool = accounts.filter((a) => measurable(a) && (!opts.linkedOnly || a.link_status === "linked") && (!opts.platform || a.platform === opts.platform));
  if (!pool.length) return null;
  return [...pool].sort((a, b) => (b.median_views_30d ?? 0) - (a.median_views_30d ?? 0) || (a.platform === "tiktok" ? -1 : b.platform === "tiktok" ? 1 : 0))[0];
}

/** Rango por defecto de las propuestas sin cifras confirmadas: 10–50 €. */
export const DEFAULT_PROPOSAL = { minCents: 1000, maxCents: 5000, suggestedCents: 2500 };

/** Límites del precio por vídeo del perfil, en euros enteros (redondeo hacia dentro, mínimo 1 €) (#115). */
export function priceBoundsEur(suggestedCents: number | null, params: PricingParams = DEFAULT_PRICING): { min: number; max: number } {
  if (!suggestedCents) return { min: DEFAULT_PROPOSAL.minCents / 100, max: DEFAULT_PROPOSAL.maxCents / 100 };
  const b = creatorPriceBounds(suggestedCents, params);
  const min = Math.max(1, Math.ceil(b.minCents / 100));
  return { min, max: Math.max(min, Math.floor(b.maxCents / 100)) };
}

export interface CreatorPricing {
  factor: number;
  /** Sugerido orientativo con cuentas medidas aunque no estén vinculadas (solo para enseñar en el asistente). */
  estimated: { platform: string; views: number; cents: number } | null;
  /** Sugerido confirmado: solo cuentas vinculadas. Es el que se guarda y el que limita las propuestas. */
  confirmed: { platform: string; views: number; cents: number } | null;
  /** Sugerido fijado a mano por Ritmya (creators.suggested_override_cents): manda sobre el calculado (#430). */
  manual: number | null;
  /** Límites del precio del perfil (euros enteros), según el manual, el confirmado o, si no hay, el orientativo. */
  bounds: { min: number; max: number };
}

/** Precio sugerido del creador a partir de sus cuentas y su audiencia. Misma función en cliente y servidor. */
export function creatorPricing(accounts: PricedAccount[], audienceCountry: string | null | undefined, params: PricingParams = DEFAULT_PRICING, overrideCents: number | null = null): CreatorPricing {
  const factor = audienceFactor(audienceCountry, params);
  const calc = (a: PricedAccount | null) => {
    if (!a) return null;
    const cents = suggestedPriceCents(a.median_views_30d ?? 0, true, params, factor);
    return cents ? { platform: a.platform, views: a.median_views_30d ?? 0, cents } : null;
  };
  const confirmed = calc(pickPrimaryAccount(accounts, { linkedOnly: true }));
  const estimated = calc(pickPrimaryAccount(accounts));
  const manual = overrideCents && overrideCents > 0 ? overrideCents : null;
  return { factor, estimated, confirmed, manual, bounds: priceBoundsEur(manual ?? confirmed?.cents ?? estimated?.cents ?? null, params) };
}

/**
 * Rango de propuesta de un creador en una campaña: su mínimo/máximo según views
 * (creator_min_pct–creator_max_pct del sugerido), acotado por la orientación de la campaña si existe.
 * Sin cifras verificadas: entre 10 y 50 € (o la orientación de la campaña).
 */
export function proposalRange(suggestedCents: number | null, campaignMin: number | null, campaignMax: number | null, params: PricingParams = DEFAULT_PRICING) {
  let min = DEFAULT_PROPOSAL.minCents;
  let max = DEFAULT_PROPOSAL.maxCents;
  let suggested = DEFAULT_PROPOSAL.suggestedCents;
  if (suggestedCents && suggestedCents > 0) {
    const b = creatorPriceBounds(suggestedCents, params);
    min = Math.max(500, b.minCents);
    max = Math.max(min + 500, b.maxCents);
    suggested = suggestedCents;
  }
  if (campaignMin != null) min = Math.max(min, campaignMin);
  if (max < min) max = min;
  // El máximo por vídeo de la campaña es un tope real (11/11/2026): manda aunque las views del creador den un rango más
  // alto; entonces su rango se queda en ese máximo. La base de datos lo comprueba igual (campaign_applications_max_price).
  if (campaignMax != null) {
    max = Math.min(max, campaignMax);
    if (min > max) min = max;
  }
  suggested = Math.min(max, Math.max(min, suggested));
  // Redondeo a 1 €; el máximo, hacia abajo, para no pasarse del tope de la campaña por el redondeo.
  const r = (c: number) => Math.round(c / 100) * 100;
  const maxCents = campaignMax != null ? Math.floor(max / 100) * 100 : r(max);
  const minCents = Math.min(r(min), maxCents);
  return { minCents, maxCents, suggestedCents: Math.min(maxCents, Math.max(minCents, r(suggested))) };
}

/**
 * Rango de propuesta del creador en una campaña para la red con la que participa (#30, #32, #123): el sugerido sale
 * solo de su cuenta VINCULADA en esa red; sin ella, el rango por defecto. El precio de partida es el precio del
 * perfil (dentro del rango) y, si no tiene, el sugerido.
 */
export function proposalRangeFor(
  accounts: PricedAccount[],
  audienceCountry: string | null | undefined,
  platform: string,
  campaign: { suggested_min_cents: number | null; suggested_max_cents: number | null },
  profilePriceCents: number | null,
  params: PricingParams = DEFAULT_PRICING,
  overrideCents: number | null = null,
) {
  const acc = pickPrimaryAccount(accounts, { linkedOnly: true, platform });
  // Con un sugerido fijado a mano por Ritmya, ese manda (como en el inicio y en Mi cuenta, #430); sigue haciendo falta
  // la cuenta vinculada de esa red.
  const suggested = acc ? (overrideCents && overrideCents > 0 ? overrideCents : suggestedPriceCents(acc.median_views_30d ?? 0, true, params, audienceFactor(audienceCountry, params))) : null;
  const r = proposalRange(suggested, campaign.suggested_min_cents, campaign.suggested_max_cents, params);
  const start = profilePriceCents ? Math.min(r.maxCents, Math.max(r.minCents, Math.round(profilePriceCents / 100) * 100)) : r.suggestedCents;
  return { ...r, startCents: start, confirmed: suggested != null };
}

/* ---------- CPM de la campaña (20261105190500_cpm_campana.sql) ---------- */

/** Límites del CPM de una campaña: los mismos que el CPM global de Parámetros (€ por 1.000 views). */
export const CAMPAIGN_CPM_LIMITS = { min: 0.1, max: 1000 } as const;

/**
 * Precio por vídeo en una campaña con CPM (misma regla que cpm_price_cents en SQL): mediana de views / 1000 × CPM,
 * redondeado a múltiplos de round_to_eur y entre min_eur y max_eur. Sin factor de audiencia (el CPM lo fija el
 * artista). null sin media o sin CPM.
 */
export function cpmPriceCents(
  medianViews: number | null | undefined,
  cpmEur: number | null | undefined,
  params: Pick<PricingParams, "round_to_eur" | "min_eur" | "max_eur"> = DEFAULT_PRICING,
): number | null {
  if (!medianViews || medianViews <= 0 || !cpmEur || cpmEur <= 0) return null;
  const round = Math.max(params.round_to_eur, 1);
  const min = Math.max(params.min_eur, 0);
  const max = Math.max(params.max_eur, min);
  const eur = Math.min(max, Math.max(min, Math.round(((medianViews / 1000) * cpmEur) / round) * round));
  return eur > 0 ? Math.round(eur * 100) : null;
}

/**
 * Mediana de views que cuenta para el precio con CPM (y para el ranking): la misma que creator_reference_median en SQL
 * (cuentas medidas de la red del producto; primero las vinculadas, luego la red de la propuesta, luego TikTok).
 */
export function cpmMedianFor(accounts: { platform: string; median_views_30d: number | null; link_status?: string | null }[], platform: string): number | null {
  const sorted = accounts
    .filter((a) => PRODUCT_PLATFORMS.includes(a.platform) && (a.median_views_30d ?? 0) > 0)
    .sort(
      (a, b) =>
        Number(b.link_status === "linked") - Number(a.link_status === "linked") ||
        Number(b.platform === platform) - Number(a.platform === platform) ||
        Number(b.platform === "tiktok") - Number(a.platform === "tiktok"),
    );
  return sorted[0]?.median_views_30d ?? null;
}
