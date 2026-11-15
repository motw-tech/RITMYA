/**
 * Reglas de negocio de campañas del lado del creador, sin dependencias (se prueban con vitest, #238).
 * La base de datos aplica las mismas bajo bloqueo (campaign_availability, apply_to_campaign, submit_video).
 */
import { formatDateEs } from "@/lib/dates";

export type Availability = "abierta" | "llena" | "sin_bolsa" | "terminada" | "cerrada";

export interface CampaignLike {
  status: string;
  end_date: string | null;
  budget_cents: number | null;
  max_creators: number | null;
}

/** Fecha de hoy en España (YYYY-MM-DD), que es como se guarda end_date. */
export function todayMadrid(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/**
 * ¿Admite creadores nuevos? (#120) Mismo orden que la función SQL campaign_availability. `freeCents` es lo libre de
 * la bolsa (campaign_free_cents: descuenta también lo pendiente y lo reservado, #354); null si no tiene bolsa.
 */
export function campaignAvailability(c: CampaignLike, creatorsIn: number, freeCents: number | null, today = todayMadrid()): Availability {
  if (c.status !== "approved" && c.status !== "active") return "cerrada";
  if (c.end_date && c.end_date < today) return "terminada";
  if (c.budget_cents != null && freeCents != null && freeCents <= 0) return "sin_bolsa";
  if (c.max_creators != null && creatorsIn >= c.max_creators) return "llena";
  return "abierta";
}

export const AVAILABILITY_LABEL: Record<Availability, { label: string; tone: string }> = {
  abierta: { label: "Activa", tone: "bg-ok/15 text-ok" },
  llena: { label: "Completa", tone: "bg-white/10 text-white/70" },
  sin_bolsa: { label: "Bolsa agotada", tone: "bg-white/10 text-white/70" },
  terminada: { label: "Terminada", tone: "bg-white/10 text-white/70" },
  cerrada: { label: "Cerrada", tone: "bg-white/10 text-white/70" },
};

/** Por qué no se puede proponer, para el botón deshabilitado. */
export function availabilityReason(a: Availability, endDate: string | null): string | undefined {
  switch (a) {
    case "llena":
      return "La campaña ya tiene todos los creadores que busca.";
    case "sin_bolsa":
      return "La bolsa de esta campaña está agotada.";
    case "terminada":
      return endDate ? `La campaña terminó el ${formatDateEs(endDate)}.` : "La campaña ha terminado.";
    case "cerrada":
      return "Esta campaña ya no admite creadores.";
    default:
      return undefined;
  }
}

/** ¿Está la propuesta en un estado en que el creador puede retirarla o dejar la campaña? */
export const isLiveApplication = (status: string | null | undefined) => status === "requested" || status === "countered" || status === "accepted";

/** Vídeos que cuentan para el máximo por creador (los sustituidos, rechazados o anulados no). */
// «Cambios pedidos» no cuenta: el enlace nuevo lo sustituye (submit_video_link), igual que en SQL.
export const countsForMax = (status: string) => status === "submitted" || status === "approved";

/**
 * ¿Puede subir un borrador (o una nueva versión) ahora? Misma regla en la ficha de campaña, «Mis vídeos» y «Te toca»
 * (D1-4), alineada con submit_video: dentro de la campaña, campaña en marcha y sin terminar (end_date), perfil
 * aprobado y bolsa libre que cubra su precio acordado. `freeCents` es campaign_free_cents (null sin bolsa).
 */
export function uploadState(
  c: { status: string; budget_cents: number | null },
  availability: Availability,
  freeCents: number | null,
  app: { status: string; agreed_cents: number | null } | null | undefined,
  approved: boolean,
  /** ¿Sigue viva su reserva? Sí mientras no tenga un vídeo en revisión o aprobado (application_reserved_cents en SQL). */
  reservationLive = true,
): { isIn: boolean; canUpload: boolean; budgetShort: boolean } {
  const isIn = app?.status === "accepted";
  // «cerrada» con la campaña en marcha = su organización está en pausa: como una campaña pausada.
  const running = (c.status === "approved" || c.status === "active") && availability !== "terminada" && availability !== "cerrada";
  // Su precio está reservado en la bolsa desde que se le aceptó (12/11/2026): para él cuenta como libre. Si no, una
  // campaña llena de reservas no le dejaría enviar su vídeo (submit_video_link sí le deja). Igual en
  // creator_pending_counts.
  const own = isIn && reservationLive ? (app?.agreed_cents ?? 0) : 0;
  const budgetShort = isIn && c.budget_cents != null && freeCents != null && (freeCents + own <= 0 || freeCents + own < (app?.agreed_cents ?? 0));
  return { isIn, canUpload: isIn && running && approved, budgetShort };
}

/**
 * Días de margen tras el plazo de publicación: pasados, la tarea diaria anula el borrador aprobado sin publicar y no se
 * paga (expire_unpublished_approvals con p_days = este valor).
 */
export const PUBLISH_GRACE_DAYS = 7;

/** Fecha a partir de la cual un aprobado sin publicar se anula: plazo de publicación + PUBLISH_GRACE_DAYS. */
export function publishCutoff(deadline: string): Date {
  return new Date(new Date(deadline).getTime() + PUBLISH_GRACE_DAYS * 86_400_000);
}

/**
 * Por qué no puede pegar el enlace de la publicación (submit_publication exige el perfil aprobado), o null si puede.
 * Mientras tanto su plazo de publicación no corre (al volver a aprobarle se alarga).
 */
export function publishBlockText(reviewStatus: string | null | undefined): string | null {
  if (reviewStatus === "approved") return null;
  return reviewStatus === "suspended"
    ? "Tu perfil está suspendido: de momento no puedes pegar el enlace de la publicación. Escríbenos desde Ayuda. Tu plazo para publicar no corre mientras tanto."
    : "Tu perfil tiene que estar aprobado para pegar el enlace de la publicación. Tu plazo para publicar no corre mientras tanto.";
}

/** Ventana de los avisos que cuentan para el umbral de 3 (issue_strike: avisos y penalizaciones de los últimos 90 días). */
export const STRIKE_WINDOW_DAYS = 90;

/** Avisos dentro de la ventana de 90 días (D1-5), en el mismo orden en que llegan. */
export function recentStrikes<T extends { created_at: string }>(strikes: T[], now = new Date()): T[] {
  const from = now.getTime() - STRIKE_WINDOW_DAYS * 86_400_000;
  return strikes.filter((s) => new Date(s.created_at).getTime() > from);
}

/**
 * Plazo de pago: 15 días desde que recibimos la factura (invoice_received_at, fija; D1-6). updated_at solo como
 * respaldo para cobros sin esa fecha: cambia con las remesas y las transferencias, y el plazo no debe moverse.
 */
export function paymentDue(p: { status: string; updated_at: string | null; invoice_received_at?: string | null }): string | null {
  const from = p.invoice_received_at ?? p.updated_at;
  return p.status === "invoice_received" && from ? new Date(new Date(from).getTime() + 15 * 86400000).toISOString() : null;
}
