/**
 * Bonus por vídeo del sistema anterior (#289, #34, #178). Desde 20261105190400_bolsa_ranking.sql las campañas nuevas
 * no crean bonus: premian al top 3 con la bolsa de premios (src/lib/prizes.ts). Esto queda para terminar los bonus que
 * siguen en juego en las campañas anteriores.
 *
 * Bonus por rendimiento. Las reglas que valen para el dinero están en SQL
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
 * («reached», solo en la pasada en que se alcanza) y cuando se libera («granted»); a Ritmya y a la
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

/** Días antes del día del bonus a partir de los que la bandeja avisa si no hay views medidas. */
export const BONUS_UNMEASURED_LEAD_DAYS = 3;
/** Una medición más antigua que esto ya no cuenta como reciente para la bandeja. */
export const BONUS_UNMEASURED_STALE_DAYS = 2;

/**
 * ¿Bonus en juego sin views medidas? (misma regla que admin_counts.bonus_unmeasured). Desde 3 días antes del día del
 * bonus: sin medición en los últimos 2 días o, pasado el día, sin la medición que necesita evaluate_video_bonus
 * (posterior al día anterior al del bonus y sin «no encontrado» pendiente). Sin medición el bonus no se decide solo:
 * el admin tiene que anotar las views a mano.
 */
export function bonusUnmeasured(
  v: { status: string; publication_status: string | null; bonus_status: string | null; published_at: string | null; verified_at: string | null; views_measured_at: string | null; missing_checks: number },
  bonusDay: number,
  now = Date.now(),
): boolean {
  if (v.status !== "approved" || v.publication_status !== "verified" || (v.bonus_status !== "reserved" && v.bonus_status !== "pending")) return false;
  const baseIso = v.published_at ?? v.verified_at;
  if (!baseIso) return false;
  const DAY = 86_400_000;
  const base = new Date(baseIso).getTime();
  const day = Math.max(1, bonusDay);
  if (now < base + (day - BONUS_UNMEASURED_LEAD_DAYS) * DAY) return false;
  if (!v.views_measured_at) return true;
  const measured = new Date(v.views_measured_at).getTime();
  if (measured < now - BONUS_UNMEASURED_STALE_DAYS * DAY) return true;
  return now >= base + day * DAY && (measured < base + (day - 1) * DAY || v.missing_checks > 0);
}

/** Aviso al creador cuando su bonus se anula o se pierde (G6), con el motivo que guarda evaluate_video_bonus. */
export function bonusLostText(result: "void" | "missed", campaign: string, note: string | null | undefined): string {
  const why = note?.trim() ? ` ${note.trim().replace(/\.?$/, ".")}` : "";
  const head = result === "void" ? `Tu vídeo en «${campaign}» se ha quedado sin bonus.` : `Tu vídeo en «${campaign}» no ha conseguido el bonus.`;
  return `${head}${why} Si crees que es un error (por ejemplo, el vídeo sigue publicado o las views no cuadran), escríbenos desde Ayuda y lo revisamos.`;
}

/**
 * Dinero de un creador que pide la baja (G5), a partir de creator_money_summary: el saldo sin cobrar que tiene que
 * confirmar (disponible + pendiente, sin los bonus pendientes, que se anulan con la baja), lo que espera a que se
 * verifique la publicación y el bonus que pierde (pendiente + en juego). `confirmCents` = saldo + vídeos sin pagar.
 */
export function deletionMoney(m: { available_cents?: number | null; held_cents?: number | null; pending_cents?: number | null; pending_bonus_cents?: number | null; awaiting_publication_cents?: number | null; bonus_possible_cents?: number | null }) {
  // Lo retenido por revisión de publicación también es saldo sin cobrar: se avisa al darse de baja.
  const available = Math.max(0, m.available_cents ?? 0) + Math.max(0, m.held_cents ?? 0);
  const pendingBonus = Math.max(0, m.pending_bonus_cents ?? 0);
  const pending = Math.max(0, (m.pending_cents ?? 0) - pendingBonus);
  const awaiting = Math.max(0, m.awaiting_publication_cents ?? 0);
  // Lo que hay que confirmar para darse de baja: el saldo sin cobrar y los vídeos aprobados sin pagar (con la baja ya
  // no se pagan: release_creator_commitments y pay_video).
  return { balanceCents: available + pending, availableCents: available, pendingCents: pending, awaitingCents: awaiting, lostBonusCents: pendingBonus + Math.max(0, m.bonus_possible_cents ?? 0), confirmCents: available + pending + awaiting };
}
