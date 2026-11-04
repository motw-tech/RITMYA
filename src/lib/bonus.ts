/**
 * Bonus por rendimiento (#289, #34, #178). Las reglas que valen para el dinero están en SQL
 * (set_application_bonus_target, approve_video y evaluate_video_bonus); aquí están los mismos cálculos para
 * enseñarlos antes de aceptar o grabar, y los textos.
 *
 *  · Objetivo: bonus_multiplier × la mediana de views de la cuenta vinculada del creador, fijado al aceptar.
 *  · Importe: bonus_pct_of_price % del precio acordado por vídeo.
 *  · Financiación: la bolsa de la campaña. Al aprobar cada vídeo se reserva su bonus (con tope bonus_pool_pct %
 *    de la bolsa); el día 30 se paga si el vídeo sigue publicado y llegó al objetivo, o se libera.
 */

export interface BonusParams {
  bonus_multiplier: number;
  bonus_pct_of_price: number;
  bonus_pool_pct: number;
}

/** Views objetivo para una mediana (null si no hay mediana o el bonus está desactivado). */
export function bonusTargetViews(medianViews: number | null | undefined, multiplier: number): number | null {
  if (!medianViews || medianViews <= 0 || !(multiplier > 0)) return null;
  return Math.ceil(medianViews * multiplier);
}

/** Importe del bonus para un precio por vídeo (en céntimos, redondeo como en SQL). */
export function bonusCents(priceCents: number | null | undefined, pct: number): number | null {
  if (!priceCents || priceCents <= 0 || !(pct > 0)) return null;
  const v = Math.round((priceCents * pct) / 100);
  return v > 0 ? v : null;
}

/** Parte de la bolsa que pueden usar los bonus. */
export function bonusPoolCents(budgetCents: number | null | undefined, poolPct: number): number | null {
  if (budgetCents == null) return null;
  return Math.floor((budgetCents * Math.max(0, poolPct)) / 100);
}

/** Progreso hacia el objetivo (0-1) para la barra del creador. */
export function bonusProgress(views: number | null | undefined, target: number | null | undefined): number {
  if (!target || target <= 0) return 0;
  return Math.max(0, Math.min(1, (views ?? 0) / target));
}

export type BonusStatus = "reserved" | "pending" | "granted" | "missed" | "void";

export const BONUS_STATUS: Record<BonusStatus, { label: string; tone: string }> = {
  reserved: { label: "Bonus en juego", tone: "text-brand" },
  pending: { label: "Objetivo alcanzado · bonus pendiente", tone: "text-warn" },
  // «granted» = el bonus ya está en el saldo del creador (disponible), no que lo haya cobrado (#352).
  granted: { label: "Bonus disponible", tone: "text-ok" },
  missed: { label: "Sin bonus", tone: "text-white/50" },
  void: { label: "Sin bonus", tone: "text-white/50" },
};

/**
 * Aviso que toca tras evaluar un bonus en la tarea diaria (#297, #305, #356): al creador cuando llega al objetivo
 * («reached», solo en la pasada en que se alcanza) y cuando se libera («granted»); a Viralizamos y a la
 * organización si no hay saldo, solo la primera vez. «pending», «waiting»… no avisan.
 */
export function bonusNotice(res: { result: string; first?: boolean }): "reached" | "granted" | "no_balance" | null {
  if (res.result === "no_balance") return res.first ? "no_balance" : null;
  if (res.result === "reached" || res.result === "granted") return res.result;
  return null;
}

/** Días que faltan para el cálculo del bonus (desde la publicación verificada). */
export function daysToBonus(publishedAt: string | Date | null | undefined, bonusDay: number, now = new Date()): number | null {
  if (!publishedAt) return null;
  const t = new Date(publishedAt).getTime() + bonusDay * 86_400_000;
  return Math.max(0, Math.ceil((t - now.getTime()) / 86_400_000));
}
