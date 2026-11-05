/**
 * Cálculos de la web pública con las mismas reglas que la plataforma (src/lib/economics.ts y src/lib/pricing.ts),
 * para que la calculadora de /precios, el ejemplo de /artistas y el slider de la home no se contradigan.
 */
import { serviceFee } from "@/lib/economics";
import { bonusCents, bonusPoolCents } from "@/lib/bonus";
import { suggestedPriceCents, type PricingParams } from "@/lib/pricing";

export interface CampaignEstimate {
  budgetEur: number;
  feeEur: number;
  /** Saldo que queda para pagar vídeos tras el % de servicio. */
  balanceEur: number;
  /** Vídeos que caben en el saldo al precio medio, descontada la reserva de bonus (0 si no llega para ninguno). */
  videos: number;
  /** Bonus que se reservaría de la bolsa al aprobar esos vídeos (como máximo; lo que no se gana vuelve a la bolsa). */
  bonusReservedEur: number;
  views: number;
  /** CPM previsto sobre lo que paga el artista (0 si no hay views). */
  cpmEur: number;
}

/** Bonus por rendimiento (Parámetros): % del precio que se reserva por vídeo y tope de la bolsa para bonus. */
export interface BonusReserve {
  pctOfPrice: number;
  poolPct: number;
}

/**
 * Ingreso → servicio de Viralizamos (servicePct %) → saldo (bolsa) → vídeos al precio medio de cada creador.
 * Con `bonus`, cada vídeo aprobado reserva además su bonus en la bolsa como approve_video: bonusCents del precio, sin
 * pasar del tope bonusPoolCents ni de lo que quede en la bolsa (nunca impide aprobar). Es el peor caso: lo que no se
 * gana vuelve a la bolsa, y los creadores sin objetivo de views no reservan nada.
 * Views esperadas por vídeo = precio / CPM de referencia × 1.000 (la inversa del precio sugerido).
 */
export function estimateCampaign(budgetEur: number, servicePct: number, avgPriceEur: number, referenceCpmEur: number, bonus?: BonusReserve): CampaignEstimate {
  const { fee_cents, net_cents } = serviceFee(Math.round(budgetEur * 100), servicePct);
  const balanceEur = net_cents / 100;
  const price = Math.round(avgPriceEur * 100);
  const perVideo = bonus ? (bonusCents(price, bonus.pctOfPrice) ?? 0) : 0;
  const cap = bonus ? (bonusPoolCents(net_cents, bonus.poolPct) ?? 0) : 0;
  let videos = 0;
  let used = 0;
  let reserved = 0;
  while (price > 0 && used + price <= net_cents) {
    used += price;
    const r = Math.max(0, Math.min(perVideo, cap - reserved, net_cents - used));
    used += r;
    reserved += r;
    videos++;
  }
  const views = referenceCpmEur > 0 ? videos * (avgPriceEur / referenceCpmEur) * 1000 : 0;
  return { budgetEur, feeEur: fee_cents / 100, balanceEur, videos, bonusReservedEur: reserved / 100, views, cpmEur: views > 0 ? (budgetEur / views) * 1000 : 0 };
}

/** Precio sugerido (en euros) para una mediana de views, con la misma regla que el alta del creador (factor de país 1). */
export function suggestedPriceEur(medianViews: number, pricing: PricingParams): number {
  return (suggestedPriceCents(medianViews, true, pricing) ?? pricing.min_eur * 100) / 100;
}
