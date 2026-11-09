/**
 * Tipo de campaña y servicios de Ritmya con cuota fija (reunión de socios del 06/11/2026). Sin dependencias de
 * servidor: lo usan los formularios (cliente), las acciones y las fichas.
 *
 * - Tipo (`campaigns.content_type`): trend de fotos, trend de baile, lipsync u otro. Se ve con icono y etiqueta.
 * - Servicios (se SUMAN a la bolsa, no salen de ella): «Elegid los creadores por mí» (selection_mode = 'ritmya'),
 *   «Creadme el trend» (trend_by_ritmya) y «Gestionad las aprobaciones» (review_mode = 'ritmya'). La cuota se fija
 *   al enviar la campaña (service_fee_cents y su desglose service_fees) y se cobra al saldo de la organización cuando
 *   Ritmya la publica (función charge_campaign_service_fee, movimiento 'service_fee').
 */
import type { IconName } from "@/components/app/icons";

export const CONTENT_TYPES = ["photo_trend", "dance_trend", "lipsync", "other"] as const;
export type ContentType = (typeof CONTENT_TYPES)[number];

export const CONTENT_TYPE_INFO: Record<ContentType, { label: string; icon: IconName }> = {
  photo_trend: { label: "Trend de fotos", icon: "camera" },
  dance_trend: { label: "Trend de baile", icon: "dance" },
  lipsync: { label: "Lipsync", icon: "mic" },
  other: { label: "Otro", icon: "sparkles" },
};

/** Etiqueta e icono del tipo de una campaña (lo desconocido o vacío cuenta como «Otro»). */
export function contentTypeInfo(t: string | null | undefined): { key: ContentType; label: string; icon: IconName } {
  const key = (CONTENT_TYPES as readonly string[]).includes(t ?? "") ? (t as ContentType) : "other";
  return { key, ...CONTENT_TYPE_INFO[key] };
}

/** Precios de los servicios (Admin → Parámetros, clave de configuración 'services'), en euros. */
export interface ServicePrices {
  /** «Elegid los creadores por mí»: euros por cada 1.000 € de bolsa (en bruto, como la ve el artista). */
  select_fee_per_1000: number;
  /** Mínimo del servicio anterior (también si la campaña no tiene bolsa). */
  select_fee_min: number;
  /** «Creadme el trend». */
  trend_fee: number;
  /** «Gestionad las aprobaciones». */
  review_fee: number;
  /** «Hacedlo todo por mí»: los tres servicios a precio cerrado (reunión del 09/11/2026). */
  all_fee: number;
}

export const DEFAULT_SERVICE_PRICES: ServicePrices = { select_fee_per_1000: 100, select_fee_min: 100, trend_fee: 100, review_fee: 100, all_fee: 175 };

export const SERVICE_KEYS = ["select", "trend", "review"] as const;
export type ServiceKey = (typeof SERVICE_KEYS)[number];

export const SERVICE_INFO: Record<ServiceKey, { label: string; short: string; help: string }> = {
  select: { label: "Elegid los creadores por mí", short: "Ritmya elige los creadores", help: "Ritmya acepta o rechaza las propuestas de los creadores por vosotros. Las veréis en la campaña, pero sin decidirlas." },
  trend: { label: "Creadme el trend", short: "Ritmya crea el trend", help: "Ritmya diseña el trend y escribe el brief para los creadores: no hace falta que lo escribáis vosotros." },
  review: { label: "Gestionad las aprobaciones", short: "Ritmya aprueba los vídeos", help: "Ritmya aprueba, pide cambios o rechaza los vídeos de los creadores. Los veréis en la campaña, pero sin decidirlos." },
};

/** Servicios elegidos; `all`: los tres en el paquete «Hacedlo todo por mí» (precio cerrado). */
export type ServiceChoice = Record<ServiceKey, boolean> & { all?: boolean };

export const ALL_SERVICES_INFO = { label: "Hacedlo todo por mí", help: "Ritmya elige los creadores, crea el trend y gestiona las aprobaciones: vosotros solo veis los resultados." };

/** Desglose de la cuota en céntimos (solo los servicios elegidos, o `all` con el paquete) y el total. */
export type ServiceFees = Partial<Record<ServiceKey | "all", number>> & { total: number };

const cents = (eur: number) => Math.round((Number(eur) || 0) * 100);

/** Cuota del servicio de elegir creadores para una bolsa en bruto (sin bolsa: el mínimo). */
export function selectFeeCents(prices: ServicePrices, grossBudgetCents: number | null | undefined): number {
  const proportional = grossBudgetCents ? Math.round((grossBudgetCents * (Number(prices.select_fee_per_1000) || 0)) / 1000) : 0;
  return Math.max(cents(prices.select_fee_min), proportional);
}

/**
 * Cuota de los servicios elegidos. `grossBudgetCents`: la bolsa tal como la escribe el artista (en bruto). La cuota se
 * cobra tal cual (no se pasa a neto ni a bruto): es el precio que el artista ve y acepta.
 */
export function serviceFeesCents(prices: ServicePrices, choice: Partial<ServiceChoice>, grossBudgetCents: number | null | undefined): ServiceFees {
  const out: ServiceFees = { total: 0 };
  if (choice.all) {
    out.all = cents(prices.all_fee);
    out.total = out.all;
    return out;
  }
  if (choice.select) out.select = selectFeeCents(prices, grossBudgetCents);
  if (choice.trend) out.trend = cents(prices.trend_fee);
  if (choice.review) out.review = cents(prices.review_fee);
  out.total = (out.select ?? 0) + (out.trend ?? 0) + (out.review ?? 0);
  return out;
}

/** Servicios contratados de una campaña a partir de sus columnas. */
export function campaignServices(c: { selection_mode?: string | null; review_mode?: string | null; trend_by_ritmya?: boolean | null; service_fees?: unknown }): ServiceChoice {
  const all = !!c.service_fees && typeof c.service_fees === "object" && "all" in (c.service_fees as Record<string, unknown>);
  return { select: c.selection_mode === "ritmya", trend: !!c.trend_by_ritmya, review: c.review_mode === "ritmya", ...(all ? { all: true } : {}) };
}

/** Columnas de la campaña que fijan los servicios elegidos. */
export function servicesRow(choice: ServiceChoice) {
  return { selection_mode: choice.select ? "ritmya" : "artist", review_mode: choice.review ? "ritmya" : "artist", trend_by_ritmya: choice.trend };
}

/** Casilla de formulario marcada («on», «true» o «1»). */
export function checkedField(v: unknown): boolean {
  return v === "on" || v === "true" || v === "1" || v === true;
}

/** Servicios elegidos en un formulario (casillas svc_select, svc_trend y svc_review). */
export function servicesFromForm(raw: Record<string, unknown>): ServiceChoice {
  if (checkedField(raw.svc_all)) return { select: true, trend: true, review: true, all: true };
  return { select: checkedField(raw.svc_select), trend: checkedField(raw.svc_trend), review: checkedField(raw.svc_review) };
}

/** Mensajes del servidor cuando la organización intenta decidir lo que en esa campaña decide Ritmya. */
export const RITMYA_SELECTS = "En esta campaña Ritmya elige los creadores: las propuestas las decide Ritmya.";
export const RITMYA_REVIEWS = "En esta campaña Ritmya gestiona las aprobaciones: los vídeos los decide Ritmya.";
