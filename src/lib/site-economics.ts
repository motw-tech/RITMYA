/**
 * Cálculos de la web pública con las mismas reglas que la plataforma (src/lib/economics.ts y src/lib/pricing.ts),
 * para que la calculadora de /precios, el ejemplo de /artistas y el slider de la home no se contradigan.
 */
import { serviceFee } from "@/lib/economics";
import { suggestedPriceCents, type PricingParams } from "@/lib/pricing";

export interface CampaignEstimate {
  budgetEur: number;
  feeEur: number;
  /** Saldo que queda para pagar vídeos tras el % de servicio. */
  balanceEur: number;
  /** Vídeos que caben en el saldo al precio medio (0 si no llega para ninguno). */
  videos: number;
  views: number;
  /** CPM previsto sobre lo que paga el artista (0 si no hay views). */
  cpmEur: number;
}

/**
 * Ingreso → servicio de Viralizamos (servicePct %) → saldo → vídeos al precio medio de cada creador.
 * Views esperadas por vídeo = precio / CPM de referencia × 1.000 (la inversa del precio sugerido).
 */
export function estimateCampaign(budgetEur: number, servicePct: number, avgPriceEur: number, referenceCpmEur: number): CampaignEstimate {
  const { fee_cents, net_cents } = serviceFee(Math.round(budgetEur * 100), servicePct);
  const balanceEur = net_cents / 100;
  const videos = avgPriceEur > 0 ? Math.floor(balanceEur / avgPriceEur) : 0;
  const views = referenceCpmEur > 0 ? videos * (avgPriceEur / referenceCpmEur) * 1000 : 0;
  return { budgetEur, feeEur: fee_cents / 100, balanceEur, videos, views, cpmEur: views > 0 ? (budgetEur / views) * 1000 : 0 };
}

/** Precio sugerido (en euros) para una mediana de views, con la misma regla que el alta del creador (factor de país 1). */
export function suggestedPriceEur(medianViews: number, pricing: PricingParams): number {
  return (suggestedPriceCents(medianViews, true, pricing) ?? pricing.min_eur * 100) / 100;
}
