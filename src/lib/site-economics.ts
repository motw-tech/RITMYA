/**
 * Cálculos de la web pública con las mismas reglas que la plataforma (src/lib/economics.ts y src/lib/pricing.ts),
 * para que la calculadora de /precios, el ejemplo de /artistas y el slider de la home no se contradigan.
 */
import { serviceFee } from "@/lib/economics";
import { prizeAmounts, prizePoolCents } from "@/lib/prizes";
import { suggestedPriceCents, type PricingParams } from "@/lib/pricing";

export interface CampaignEstimate {
  budgetEur: number;
  feeEur: number;
  /** Saldo (bolsa de la campaña) tras el % de servicio. */
  balanceEur: number;
  /** Vídeos que caben en la parte de la bolsa para vídeos al precio medio (0 si no llega para ninguno). */
  videos: number;
  /** Bolsa de premios: lo que se reserva para el top 3 (0 sin premios). */
  prizeReservedEur: number;
  /** Premio de cada puesto (1.º, 2.º, 3.º). */
  prizesEur: number[];
  views: number;
  /** CPM previsto sobre lo que paga el artista (0 si no hay views). */
  cpmEur: number;
}

/** Bolsa de premios (Parámetros): % de la bolsa reservado y reparto por puesto (% de la bolsa). */
export interface PrizeReserve {
  poolPct: number;
  split: number[];
  /** Tope en euros de la bolsa de premios (Parámetros, 150 €); 0 o sin dar = sin tope. */
  maxEur?: number;
}

/**
 * Ingreso → servicio de Ritmya (servicePct %) → saldo (bolsa) → bolsa de premios (prizes.poolPct %, como
 * campaign_prize_reserved) y el resto, vídeos al precio medio de cada creador.
 * Views esperadas por vídeo = precio / CPM de referencia × 1.000 (la inversa del precio sugerido).
 */
export function estimateCampaign(budgetEur: number, servicePct: number, avgPriceEur: number, referenceCpmEur: number, prizes?: PrizeReserve): CampaignEstimate {
  const { fee_cents, net_cents } = serviceFee(Math.round(budgetEur * 100), servicePct);
  const balanceEur = net_cents / 100;
  // Como lo ve el artista (docs/precios-y-comisiones.md): el presupuesto total y el precio por vídeo con el % de servicio
  // dentro, «el % del total» (el creador pide 100 € → el artista ve 125 € con un 20 %; desde el 05/12/2026). Lo que de
  // verdad cabe: el total menos el servicio (% del total) y los premios (% del total), en precios del creador.
  const pct = Math.min(Math.max(servicePct, 0), 90);
  const gross = Math.round(budgetEur * 100);
  // Premios: el % del total, como mucho el tope (150 €); con el tope, cada puesto en la misma proporción.
  const uncapped = prizes ? Math.min(gross, prizePoolCents(gross, prizes.poolPct) ?? 0) : 0;
  const cap = prizes?.maxEur && prizes.maxEur > 0 ? Math.round(prizes.maxEur * 100) : Infinity;
  const reserved = Math.min(uncapped, cap);
  const scale = uncapped > 0 ? reserved / uncapped : 1;
  const creatorPriceEur = avgPriceEur * (100 - pct) / 100;
  const forVideos = Math.max(0, net_cents - reserved);
  const creatorPrice = Math.round(creatorPriceEur * 100);
  const videos = creatorPrice > 0 ? Math.max(0, Math.floor(forVideos / creatorPrice)) : 0;
  // Las views salen del precio del creador: su mediana de views × CPM de referencia.
  const views = referenceCpmEur > 0 ? videos * (creatorPriceEur / referenceCpmEur) * 1000 : 0;
  return {
    budgetEur,
    feeEur: fee_cents / 100,
    balanceEur,
    videos,
    prizeReservedEur: reserved / 100,
    prizesEur: prizes ? prizeAmounts(gross, prizes.split).map((c) => Math.floor(c * scale) / 100) : [],
    views,
    cpmEur: views > 0 ? (budgetEur / views) * 1000 : 0,
  };
}

/** Precio sugerido (en euros) para una mediana de views, con la misma regla que el alta del creador (factor de país 1). */
export function suggestedPriceEur(medianViews: number, pricing: PricingParams): number {
  return (suggestedPriceCents(medianViews, true, pricing) ?? pricing.min_eur * 100) / 100;
}
