/** Límites de Admin → Parámetros → Vídeos y bonus (clave `campaigns`): los mismos en el formulario y en el servidor. Sin server-only. */
export const FLOW_LIMITS = {
  publish_days: [1, 60],
  publish_grace_hours: [0, 240],
  bonus_day: [7, 120],
  counter_hours: [1, 168],
  extend_window_hours: [1, 168],
  extend_hours: [1, 168],
  review_hours: [0, 720],
  min_budget_eur: [0, 100_000],
  prize_settle_days: [1, 30],
  stats_refresh_days: [1, 60],
} as const satisfies Record<string, readonly [number, number]>;

/** Múltiplo de la media para entrar en el ranking de premios (prize_min_ratio): de 0 (todos) a 5, con dos decimales. */
export const PRIZE_RATIO_LIMITS = [0, 5] as const;
