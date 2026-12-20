/** Límites de Admin → Parámetros → Vídeos y bonus (clave `campaigns`): los mismos en el formulario y en el servidor. Sin server-only. */
export const FLOW_LIMITS = {
  publish_days: [1, 60],
  publish_grace_hours: [0, 240],
  bonus_day: [7, 120],
  counter_hours: [1, 168],
  counter_warn_hours: [0, 23],
  extend_window_hours: [1, 168],
  extend_hours: [1, 168],
  review_hours: [0, 720],
  min_budget_eur: [0, 100_000],
  prize_settle_days: [1, 30],
  stats_refresh_days: [1, 60],
} as const satisfies Record<string, readonly [number, number]>;

/**
 * «; le avisamos cuando le quede 1 h» con las horas de aviso de la contraoferta (counter_warn_hours). 0, vacío o un
 * valor que no es un número: sin aviso, cadena vacía.
 */
export function counterWarnText(hours: string | number | null | undefined): string {
  const h = Number(String(hours ?? "").trim().replace(",", "."));
  if (!Number.isFinite(h) || h <= 0) return "";
  return `; le avisamos cuando le quede${h === 1 ? "" : "n"} ${h} h`;
}

/**
 * Aprobación automática (review_hours) que falla (L-P3): con estas pistas de approve_video ya no tocaba aprobarlo (el
 * artista lo acaba de revisar, ya no está pendiente, la campaña está en pausa o cerrada, o `auto_skip`: organización en
 * pausa, aún no han pasado las horas o el creador ya no está aprobado y activo). Ni cuenta como bloqueo ni se avisa.
 */
const AUTO_APPROVE_SKIP = new Set(["already_approved", "not_reviewable", "campaign_paused", "campaign_closed", "org_paused", "auto_skip", "ritmya_reviews", "not_found"]);
/** Bloqueos reales que el artista puede resolver: sin presupuesto, sin saldo o con el máximo de vídeos del creador. */
const AUTO_APPROVE_WARN = new Set(["budget_exceeded", "insufficient_balance", "max_videos"]);
export const autoApproveSkipped = (hint: string | null | undefined): boolean => !!hint && AUTO_APPROVE_SKIP.has(hint);
export const autoApproveWarns = (hint: string | null | undefined): boolean => !!hint && AUTO_APPROVE_WARN.has(hint);

/** Hora límite para responder a una contraoferta (decided_at + counter_hours, como expire_deadlines_queued). UI-2. */
export function counterDeadline(decidedAt: string | null | undefined, counterHours: number): string | null {
  if (!decidedAt) return null;
  const t = new Date(decidedAt).getTime();
  return Number.isFinite(t) ? new Date(t + counterHours * 3_600_000).toISOString() : null;
}

/** A3a: una solicitud que salió porque el creador no respondió a la contraoferta a tiempo (expire_deadlines_queued la
 *  deja `withdrawn` con esta nota). No se lista en Propuestas: está fuera de la campaña. Una baja voluntaria sí se lista. */
export const COUNTER_EXPIRED_NOTE = "No respondió a la contraoferta";
export const counterExpired = (a: { status: string; counter_note?: string | null }): boolean =>
  a.status === "withdrawn" && (a.counter_note ?? "").startsWith(COUNTER_EXPIRED_NOTE);

/** Múltiplo de la media para entrar en el ranking de premios (prize_min_ratio): de 0 (todos) a 5, con dos decimales. */
export const PRIZE_RATIO_LIMITS = [0, 5] as const;
