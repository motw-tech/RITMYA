/**
 * Formatos de campaña y CPM por formato (reunión del 13/11/2026, 20261113120000_cpm_por_formato.sql). Sin dependencias
 * de servidor: lo usan los formularios, las fichas y las acciones.
 *
 * - Una campaña admite uno, varios o los tres formatos (`campaigns.formats`): fotos, lip sync y baile.
 * - Ritmya fija un CPM por formato al publicarla (`campaigns.cpm_by_format`); por defecto, los de Parámetros. El artista
 *   no lo ve.
 * - El creador elige el formato al proponer. Su banda (reunión del 16/11/2026): del precio a (CPM del formato − 0,20) al
 *   precio a (CPM + 0,20) con su media de views (100.000 views a 0,70 → de 50 a 90 €), sin pasar del máximo por vídeo
 *   ni de lo libre, y nunca por debajo del mínimo global (min_eur). Misma regla que campaign_format_band_cents en SQL.
 */
import type { IconName } from "@/components/app/icons";
import { cpmPriceCents, DEFAULT_PRICING, formatMoney, type PricingParams } from "@/lib/pricing";

export const FORMATS = ["photo_trend", "lipsync", "dance_trend"] as const;
export type Format = (typeof FORMATS)[number];

export const FORMAT_INFO: Record<Format, { label: string; icon: IconName }> = {
  photo_trend: { label: "Fotos", icon: "camera" },
  lipsync: { label: "Lip sync", icon: "mic" },
  dance_trend: { label: "Baile", icon: "dance" },
};

/** Margen arriba y abajo del CPM del formato para la banda del creador (16/11/2026; antes, + 0,10 solo arriba). */
export const FORMAT_CPM_MARGIN = 0.2;

export const isFormat = (v: unknown): v is Format => typeof v === "string" && (FORMATS as readonly string[]).includes(v);

export const formatLabel = (f: string | null | undefined): string => (isFormat(f) ? FORMAT_INFO[f].label : "");

/** Formatos válidos, sin repetidos y en el orden de siempre (fotos, lip sync, baile). */
export function sortFormats(list: readonly unknown[] | null | undefined): Format[] {
  const set = new Set((list ?? []).filter(isFormat));
  return FORMATS.filter((f) => set.has(f));
}

/** Formatos de una campaña; las anteriores sin `formats` usan su tipo si es uno de los tres. */
export function campaignFormats(c: { formats?: readonly string[] | null; content_type?: string | null }): Format[] {
  const list = sortFormats(c.formats);
  if (list.length) return list;
  return isFormat(c.content_type) ? [c.content_type] : [];
}

/** Tipo antiguo (`content_type`) que corresponde a unos formatos: el formato si es uno solo; si no, «otro». */
export function contentTypeForFormats(formats: readonly Format[], fallback = "other"): string {
  if (formats.length === 1) return formats[0];
  return formats.length ? "other" : fallback;
}

/** CPM por formato por defecto (Admin → Parámetros). */
export function defaultFormatCpms(params: Partial<PricingParams> = DEFAULT_PRICING): Record<Format, number> {
  const pick = (k: "cpm_photo_trend" | "cpm_lipsync" | "cpm_dance_trend") => {
    const v = Number(params[k]);
    return Number.isFinite(v) && v > 0 ? v : DEFAULT_PRICING[k];
  };
  return { photo_trend: pick("cpm_photo_trend"), lipsync: pick("cpm_lipsync"), dance_trend: pick("cpm_dance_trend") };
}

/** `campaigns.cpm_by_format` leído de la base de datos (jsonb): solo formatos válidos con un CPM positivo; null sin él. */
export function parseCpmByFormat(raw: unknown): Partial<Record<Format, number>> | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const out: Partial<Record<Format, number>> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
    if (isFormat(k) && Number.isFinite(n) && n > 0) out[k] = n;
  }
  return out;
}

/** CPM de cada formato de la campaña: el dado o, si falta, el de Parámetros (como el trigger campaigns_formats_sync). */
export function cpmsForFormats(formats: readonly Format[], given: Partial<Record<Format, number | null | undefined>> | null, params: Partial<PricingParams> = DEFAULT_PRICING): Record<string, number> {
  const defaults = defaultFormatCpms(params);
  return Object.fromEntries(formats.map((f) => [f, given?.[f] ?? defaults[f]]));
}

/** Máximo del creador para un CPM de formato: el precio a CPM + 0,20 con su media (redondeo y límites de Parámetros). */
export function formatMaxCents(median: number | null | undefined, cpm: number | null | undefined, params: Pick<PricingParams, "round_to_eur" | "min_eur" | "max_eur"> = DEFAULT_PRICING): number | null {
  if (cpm == null || !(cpm > 0)) return null;
  return cpmPriceCents(median, Math.round((cpm + FORMAT_CPM_MARGIN) * 100) / 100, params);
}

/** Mínimo del creador para un CPM de formato: el precio a CPM − 0,20 con su media; si no da precio, el mínimo global. */
export function formatMinCents(median: number | null | undefined, cpm: number | null | undefined, params: Pick<PricingParams, "round_to_eur" | "min_eur" | "max_eur"> = DEFAULT_PRICING): number | null {
  if (cpm == null || !(cpm > 0)) return null;
  const low = Math.round((cpm - FORMAT_CPM_MARGIN) * 100) / 100;
  return (low > 0 ? cpmPriceCents(median, low, params) : null) ?? Math.max(Math.round(params.min_eur * 100), 100);
}

/**
 * Banda del creador en un formato: de CPM − 0,20 a CPM + 0,20 con su media; el máximo sin pasar del máximo por vídeo ni
 * de lo libre de la campaña y el mínimo nunca por encima del máximo. null sin media o sin CPM.
 */
export function formatBand(input: { median: number | null | undefined; cpm: number | null | undefined; campaignMaxCents?: number | null; freeCents?: number | null; params?: Pick<PricingParams, "round_to_eur" | "min_eur" | "max_eur"> }): { minCents: number; maxCents: number } | null {
  const params = input.params ?? DEFAULT_PRICING;
  const top = formatMaxCents(input.median, input.cpm, params);
  if (top == null) return null;
  let max = top;
  if (input.campaignMaxCents != null) max = Math.min(max, input.campaignMaxCents);
  if (input.freeCents != null) max = Math.min(max, Math.max(input.freeCents, 0));
  const min = Math.min(Math.max(formatMinCents(input.median, input.cpm, params) ?? 0, Math.round(params.min_eur * 100), 100), max);
  return { minCents: min, maxCents: max };
}

/** «Fotos: de 10 a 18 € · Lip sync: de 12 a 20 €» (sin mínimo, «hasta»; los formatos sin banda no salen). */
export function formatRangesText(bands: { format: Format; minCents?: number | null; maxCents: number | null | undefined }[]): string {
  return bands
    .filter((b) => b.maxCents != null)
    .map((b) => `${FORMAT_INFO[b.format].label}: ${b.minCents != null && b.minCents < b.maxCents! ? `de ${formatMoney(b.minCents).replace(/\s*€$/, "")} a ${formatMoney(b.maxCents)}` : `hasta ${formatMoney(b.maxCents)}`}`)
    .join(" · ");
}

/** Resumen para el listado: desde el mínimo más bajo hasta el máximo más alto de sus formatos. null sin bandas. */
export function bandsSummary(bands: ({ minCents: number; maxCents: number } | null)[]): { fromCents: number; toCents: number } | null {
  const ok = bands.filter((b): b is { minCents: number; maxCents: number } => b != null);
  if (!ok.length) return null;
  return { fromCents: Math.min(...ok.map((b) => b.minCents)), toCents: Math.max(...ok.map((b) => b.maxCents)) };
}

/**
 * Campaña por CPM por formato (13/11/2026): las nuevas, las que ya lo tienen y las que aún no se han publicado sin CPM
 * único. Las anteriores con CPM único (o publicadas sin CPM) siguen como estaban.
 */
export function usesFormatCpm(v?: { cpm_by_format?: unknown; cpm_eur?: number | null; status?: string | null } | null): boolean {
  if (!v || v.status == null) return true;
  if (v.cpm_by_format != null) return true;
  return v.cpm_eur == null && ["draft", "pending_review", "pending_approval"].includes(v.status);
}

/** Formatos del formulario («photo_trend,lipsync» en un campo oculto) → lista ordenada; lo desconocido, fuera. */
export function formatsFromInput(v: unknown): Format[] {
  if (Array.isArray(v)) return sortFormats(v);
  if (typeof v === "string") return sortFormats(v.split(/[\s,]+/).map((t) => t.trim()));
  return [];
}
