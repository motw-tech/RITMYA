/** Límites de Admin → Parámetros → Vídeos y bonus (clave `campaigns`): los mismos en el formulario y en el servidor. Sin server-only. */
export const FLOW_LIMITS = {
  publish_days: [1, 60],
  publish_grace_hours: [0, 240],
  bonus_day: [7, 120],
} as const satisfies Record<string, readonly [number, number]>;
