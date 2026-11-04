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
export const countsForMax = (status: string) => status === "submitted" || status === "changes_requested" || status === "approved";
