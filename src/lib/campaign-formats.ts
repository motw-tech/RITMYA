/**
 * Formatos de campaña y CPM por formato (reunión del 13/11/2026, 20261113120000_cpm_por_formato.sql). Sin dependencias
 * de servidor: lo usan los formularios, las fichas y las acciones.
 *
 * - Una campaña admite uno, varios o los tres formatos (`campaigns.formats`): fotos, lip sync y baile.
 * - Ritmya fija un CPM por formato al publicarla (`campaigns.cpm_by_format`); por defecto, los de Parámetros. El artista
 *   no lo ve.
 * - El creador elige el formato al proponer. Su banda (19/11/2026): el rango de su tramo de views en ese formato
 *   (src/lib/cpm-tiers.ts, Excel de tramos; 100.000 views en baile → de 25 a 90 €), sin pasar del máximo por vídeo ni de
 *   lo libre. El CPM de la campaña ya no la mueve. Misma regla que campaign_format_band_cents en SQL.
 */
import type { IconName } from "@/components/app/icons";
import { tierRangeCents } from "@/lib/cpm-tiers";
import { DEFAULT_PRICING, formatMoney, type PricingParams } from "@/lib/pricing";

export const FORMATS = ["photo_trend", "lipsync", "dance_trend"] as const;
export type Format = (typeof FORMATS)[number];

export const FORMAT_INFO: Record<Format, { label: string; icon: IconName }> = {
  photo_trend: { label: "Fotos", icon: "camera" },
  lipsync: { label: "Lip sync", icon: "mic" },
  dance_trend: { label: "Baile", icon: "dance" },
};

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

/**
 * Formato con el que se calcula el precio de una propuesta (rango y suelo de la contraoferta, 19/11/2026): el suyo; si
 * no lo tiene (propuestas de campañas anteriores a los formatos, p. ej. «Precio por CPM»), el de la campaña si es uno
 * solo; si no, baile. Misma regla que public.pricing_format en SQL.
 */
export function pricingFormat(appFormat: string | null | undefined, campaign: { formats?: readonly string[] | null; content_type?: string | null }): Format {
  if (isFormat(appFormat)) return appFormat;
  const list = campaignFormats(campaign);
  return list.length === 1 ? list[0] : "dance_trend";
}

/**
 * Formatos con banda por tramos de views (19/11/2026) en los que el creador ve su rango: los de CPM por formato; con un
 * CPM único, el de pricingFormat. Vacío en las campañas anteriores sin ningún CPM: ahí el rango es el de siempre
 * (proposalRangeFor). El creador y el artista usan la misma regla para ver el mismo rango.
 */
export function campaignBandFormats(c: { cpm_by_format?: unknown; cpm_eur?: number | null; formats?: readonly string[] | null; content_type?: string | null }): Format[] {
  if (c.cpm_by_format != null) {
    const cpms = parseCpmByFormat(c.cpm_by_format);
    return campaignFormats(c).filter((f) => cpms?.[f] != null);
  }
  return c.cpm_eur != null ? [pricingFormat(null, c)] : [];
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

/**
 * Banda del creador en un formato de una campaña: el rango de su tramo de views (cpm-tiers.ts), con el máximo sin pasar
 * del máximo por vídeo ni de lo libre de la campaña y el mínimo nunca por encima del máximo. null sin media.
 */
export function formatBand(input: { median: number | null | undefined; format: Format; campaignMaxCents?: number | null; freeCents?: number | null }): { minCents: number; maxCents: number } | null {
  const r = tierRangeCents(input.median, input.format);
  if (!r) return null;
  let max = r.maxCents;
  if (input.campaignMaxCents != null) max = Math.min(max, input.campaignMaxCents);
  if (input.freeCents != null) max = Math.min(max, Math.max(input.freeCents, 0));
  return { minCents: Math.min(r.minCents, max), maxCents: max };
}

/** «Fotos: de 4 a 29 € · Baile: de 5 a 36 €» (19/11/2026: el creador ve su rango). Los formatos sin banda no salen. */
export function formatRangesText(bands: { format: Format; minCents: number | null | undefined; maxCents: number | null | undefined }[]): string {
  return bands
    .filter((b) => b.minCents != null && b.maxCents != null)
    .map((b) => `${FORMAT_INFO[b.format].label}: ${rangeText(b.minCents!, b.maxCents!)}`)
    .join(" · ");
}

/** «de 5 a 36 €» (o «36 €» si el mínimo y el máximo coinciden). */
export function rangeText(minCents: number, maxCents: number): string {
  return minCents >= maxCents ? formatMoney(maxCents) : `de ${formatMoney(minCents).replace(/\s?€$/, "")} a ${formatMoney(maxCents)}`;
}

/**
 * Lo que puede pedir por vídeo un creador con esa mediana de views, por formato («Fotos de 12 a 40 € · …»), según la
 * tabla de tramos (cpm-tiers.ts). Es lo que cobra de verdad; el «sugerido» antiguo (1 € por 1.000 views) ya no (Joan,
 * 18/12/2026: con 244.000 views el admin decía «244 €»). null sin mediana.
 */
export function tierRangesText(median: number | null | undefined): string | null {
  const parts = FORMATS.flatMap((f) => {
    const r = tierRangeCents(median, f);
    return r ? [`${FORMAT_INFO[f].label} ${rangeText(r.minCents, r.maxCents)}`] : [];
  });
  return parts.length ? parts.join(" · ") : null;
}

/** Resumen para el listado: el mínimo más bajo y el máximo más alto de sus formatos. null sin bandas. */
export function bandsSpan(bands: ({ minCents: number; maxCents: number } | null)[]): { minCents: number; maxCents: number } | null {
  const ok = bands.filter((b): b is { minCents: number; maxCents: number } => b != null);
  return ok.length ? { minCents: Math.min(...ok.map((b) => b.minCents)), maxCents: Math.max(...ok.map((b) => b.maxCents)) } : null;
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
