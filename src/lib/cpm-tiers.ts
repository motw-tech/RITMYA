/**
 * Rangos de precio por tramos de views (19/11/2026, «RITMYA · Rangos de CPM por formato.xlsx»). Sustituyen a la banda
 * CPM de la campaña ± 0,20: el rango de un creador depende solo de su mediana de views de los últimos 30 días y del
 * formato, igual en todas las campañas (la campaña solo lo acota con su máximo por vídeo y lo que queda libre).
 *
 *  - Menos de 20.000 views: precio fijo de 0 a 20 € (baile), 18 € (lip sync) o 16 € (fotos).
 *  - Desde 20.000: mediana × CPM / 1000, con un CPM mínimo y máximo por tramo que baja poco a poco al crecer el perfil.
 *  - Al subir de tramo el precio nunca baja: ni el mínimo ni el máximo quedan por debajo de lo que daba el tramo anterior
 *    en su límite («Nunca baja de»).
 *  - Lip sync, un 10 % más barato que baile; fotos, un 20 %.
 *
 * Es el precio que PIDE el creador: cobra un 10 % menos (su comisión) y el artista lo ve con su % de servicio encima.
 * Se redondea al euro (como enseña el Excel) y nunca baja de 1 €, porque una propuesta no puede ser de 0 €. Misma tabla y
 * misma regla que public.cpm_tier_band_cents en SQL (20261119120000_cpm_por_tramos.sql); cpm-tiers.test.ts comprueba
 * las cifras del Excel.
 */
import type { Format } from "@/lib/campaign-formats";

/** Un tramo desde `from` views: CPM en céntimos por cada 1.000 views (0,15 € → 15) y suelo en céntimos. */
export interface CpmTier {
  from: number;
  cpmMin: number;
  cpmMax: number;
  floorMinCents: number;
  floorMaxCents: number;
}

export interface FormatTiers {
  /** Por debajo de FIXED_UNTIL_VIEWS: precio fijo de 0 a este máximo (céntimos). */
  fixedMaxCents: number;
  tiers: CpmTier[];
}

/** Hasta aquí (sin incluir) el precio es fijo. */
export const FIXED_UNTIL_VIEWS = 20_000;

/** Precio mínimo real de una propuesta: 1 € (el Excel dice 0, pero no se puede proponer gratis). */
export const TIER_MIN_CENTS = 100;

/**
 * Lo mínimo que se puede pedir u ofrecer por un vídeo (22/11/2026): 1 €. El rango del creador se le enseña, pero por
 * abajo es orientativo (puede pedir menos); por arriba, el máximo de su tramo manda. Lo mismo en SQL
 * (20261122100000_minimo_un_euro.sql).
 */
export const MIN_PRICE_CENTS = 100;

/** Hoja «Parámetros» del Excel, columna a columna. */
export const CPM_TIERS: Record<Format, FormatTiers> = {
  dance_trend: {
    fixedMaxCents: 2000,
    tiers: [
      { from: 20_000, cpmMin: 15, cpmMax: 120, floorMinCents: 0, floorMaxCents: 2000 },
      { from: 40_000, cpmMin: 15, cpmMax: 110, floorMinCents: 600, floorMaxCents: 4800 },
      { from: 75_000, cpmMin: 25, cpmMax: 90, floorMinCents: 1125, floorMaxCents: 8250 },
      { from: 150_000, cpmMin: 25, cpmMax: 80, floorMinCents: 3750, floorMaxCents: 13500 },
      { from: 300_000, cpmMin: 14, cpmMax: 70, floorMinCents: 7500, floorMaxCents: 24000 },
    ],
  },
  lipsync: {
    fixedMaxCents: 1800,
    tiers: [
      { from: 20_000, cpmMin: 14, cpmMax: 110, floorMinCents: 0, floorMaxCents: 1800 },
      { from: 40_000, cpmMin: 14, cpmMax: 100, floorMinCents: 560, floorMaxCents: 4400 },
      { from: 75_000, cpmMin: 23, cpmMax: 80, floorMinCents: 1050, floorMaxCents: 7500 },
      { from: 150_000, cpmMin: 23, cpmMax: 70, floorMinCents: 3450, floorMaxCents: 12000 },
      { from: 300_000, cpmMin: 13, cpmMax: 65, floorMinCents: 6900, floorMaxCents: 21000 },
    ],
  },
  photo_trend: {
    fixedMaxCents: 1600,
    tiers: [
      { from: 20_000, cpmMin: 12, cpmMax: 95, floorMinCents: 0, floorMaxCents: 1600 },
      { from: 40_000, cpmMin: 12, cpmMax: 90, floorMinCents: 480, floorMaxCents: 3800 },
      { from: 75_000, cpmMin: 20, cpmMax: 70, floorMinCents: 900, floorMaxCents: 6750 },
      { from: 150_000, cpmMin: 20, cpmMax: 65, floorMinCents: 3000, floorMaxCents: 10500 },
      { from: 300_000, cpmMin: 11, cpmMax: 55, floorMinCents: 6000, floorMaxCents: 19500 },
    ],
  },
};

/** Tramo de una mediana (el último cuyo «desde» no la supera); null por debajo de 20.000 views. */
export function tierFor(median: number, format: Format): CpmTier | null {
  if (median < FIXED_UNTIL_VIEWS) return null;
  const tiers = CPM_TIERS[format].tiers;
  let found = tiers[0];
  for (const t of tiers) if (median >= t.from) found = t;
  return found;
}

/** Al euro, como el Excel (TEXT(x;"0"): la mitad, hacia arriba). */
const toEuroCents = (cents: number) => Math.round(cents / 100) * 100;

/**
 * Rango que puede pedir un creador en un formato, en céntimos y al euro: { minCents, maxCents }. null sin mediana.
 * 30.000 views en baile → de 5 € (4,50) a 36 €; 100.000 → de 25 € a 90 €; 300.000 → de 75 € a 240 €.
 */
export function tierRangeCents(median: number | null | undefined, format: Format): { minCents: number; maxCents: number } | null {
  if (median == null || !Number.isFinite(median) || median <= 0) return null;
  const m = Math.floor(median);
  const tier = tierFor(m, format);
  // Céntimos exactos: mediana × CPM (céntimos por 1.000 views) / 1000, sin errores de coma flotante.
  const rawMin = tier ? Math.max((m * tier.cpmMin) / 1000, tier.floorMinCents) : 0;
  const rawMax = tier ? Math.max((m * tier.cpmMax) / 1000, tier.floorMaxCents) : CPM_TIERS[format].fixedMaxCents;
  const minCents = Math.max(TIER_MIN_CENTS, toEuroCents(rawMin));
  return { minCents, maxCents: Math.max(minCents, toEuroCents(rawMax)) };
}

/** El rango de los tres formatos para una mediana; null sin mediana. */
export function tierRangesFor(median: number | null | undefined): Record<Format, { minCents: number; maxCents: number }> | null {
  const dance = tierRangeCents(median, "dance_trend");
  if (!dance) return null;
  return { dance_trend: dance, lipsync: tierRangeCents(median, "lipsync")!, photo_trend: tierRangeCents(median, "photo_trend")! };
}

/** Lo que cobra el creador de lo que pide: −10 % (o su comisión), al céntimo. */
export const creatorGetsCents = (askCents: number, feePct = 10) => Math.round((askCents * (100 - feePct)) / 100);
