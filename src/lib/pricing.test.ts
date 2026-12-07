import { describe, expect, it } from "vitest";
import { DEFAULT_PRICING, PRICE_WINDOW_DAYS, creatorMinCents, estimatedViews, audienceFactor, creatorPriceBounds, creatorPricing, formatEur, formatMoney, formatNumber, median, proposalRange, suggestedPriceCents, summarizeVideos } from "@/lib/pricing";
import { fillPanelText, mismatchedPercents } from "@/lib/panel-content";

// Intl puede usar espacio normal o duro antes de "€" según la versión de ICU.
const norm = (s: string) => s.replace(/ /g, " ");

describe("formatMoney (#54)", () => {
  it("muestra céntimos cuando los hay", () => {
    expect(norm(formatMoney(18450))).toBe("184,50 €");
    expect(norm(formatMoney(225))).toBe("2,25 €");
  });
  it("importes redondos sin decimales y null como guion", () => {
    expect(norm(formatMoney(20000))).toBe("200 €");
    expect(formatMoney(null)).toBe("—");
  });
  it("formatEur sigue redondeando (solo para marketing)", () => {
    expect(norm(formatEur(18450))).toBe("185 €");
  });
  it("separador de miles también con 4 cifras (I11)", () => {
    expect(norm(formatMoney(250000))).toBe("2.500 €");
    expect(norm(formatEur(250000))).toBe("2.500 €");
    expect(formatNumber(4200)).toBe("4.200");
    expect(formatNumber(1234567)).toBe("1.234.567");
  });
});

describe("precios", () => {
  it("mediana", () => {
    expect(median([1, 3, 2])).toBe(2);
    expect(median([10, 20, 30, 40])).toBe(25); // par: media de los dos centrales (redondeada)
  });
  it("límites del precio del creador respecto al sugerido", () => {
    const b = creatorPriceBounds(10000, DEFAULT_PRICING);
    expect(b.minCents).toBe(Math.round((10000 * DEFAULT_PRICING.creator_min_pct) / 100));
    expect(b.maxCents).toBe(Math.round((10000 * DEFAULT_PRICING.creator_max_pct) / 100));
  });
  it("precio sugerido dentro del mínimo y máximo de la configuración", () => {
    const p = suggestedPriceCents(1_000_000_000, true, DEFAULT_PRICING);
    expect(p).toBe(DEFAULT_PRICING.max_eur * 100);
  });
  it("rango de propuesta acotado por la orientación de la campaña", () => {
    const r = proposalRange(10000, 6000, 8000, DEFAULT_PRICING);
    expect(r.minCents).toBeGreaterThanOrEqual(6000);
    expect(r.maxCents).toBeLessThanOrEqual(8000);
  });
  it("el máximo de la campaña es un tope real aunque las views del creador den más (Secret Novio, 11/11/2026)", () => {
    // Sugerido de 600 € (rango propio 300–1.200 €) en una campaña con máximo de 100 € por vídeo.
    const r = proposalRange(60_000, null, 10_000, DEFAULT_PRICING);
    expect(r.maxCents).toBe(10_000);
    expect(r.minCents).toBeLessThanOrEqual(10_000);
    expect(r.suggestedCents).toBeLessThanOrEqual(10_000);
  });
  it("el máximo se redondea hacia abajo: 96,67 € de tope → como mucho 96 €", () => {
    expect(proposalRange(10_000, null, 9_667, DEFAULT_PRICING).maxCents).toBe(9_600);
  });
});

describe("textos del panel (#106)", () => {
  const vars = { fee_pct: 12, payout_min: 25, payout_days: "del 1 al 15" };
  it("rellena los marcadores", () => {
    expect(fillPanelText("Se descuenta un {fee_pct} % (mínimo {payout_min} €, {payout_days})", vars)).toBe("Se descuenta un 12 % (mínimo 25 €, del 1 al 15)");
  });
  it("no cambia el «10 % de gestión» (comisión del creador por campaña) por el % del cobro anticipado", () => {
    expect(fillPanelText("Comisión del 10 % de gestión en cada campaña", vars)).toBe("Comisión del 10 % de gestión en cada campaña");
  });
  it("detecta porcentajes distintos del configurado", () => {
    expect(mismatchedPercents("un 10 % de gestión", 12)).toEqual(["10"]);
    expect(mismatchedPercents("un 12 % de gestión", 12)).toEqual([]);
  });
});

describe("precio con 30 días de vídeos con canción y sin publicidad (16/11/2026) y audiencia España / resto", () => {
  const now = new Date("2026-11-09T12:00:00Z");
  const daysAgo = (d: number) => new Date(now.getTime() - d * 86_400_000);
  it("la mediana usa los vídeos de los últimos 30 días", () => {
    const videos = [
      ...Array.from({ length: 8 }, (_, i) => ({ views: 10_000, publishedAt: daysAgo(2 + i * 3) })), // hasta 23 días
      { views: 900_000, publishedAt: daysAgo(40) }, // fuera de la ventana
    ];
    const s = summarizeVideos(videos, DEFAULT_PRICING, now);
    expect(PRICE_WINDOW_DAYS).toBe(30);
    expect(s.videos30d).toBe(8);
    expect(s.medianViews).toBe(10_000);
    expect(s.verified).toBe(true);
  });
  it("solo cuentan los vídeos con canción y sin publicidad; si no llegan al mínimo, todos", () => {
    const songs = Array.from({ length: 8 }, (_, i) => ({ views: 20_000, publishedAt: daysAgo(1 + i), song: true }));
    const others = [
      ...Array.from({ length: 6 }, (_, i) => ({ views: 900_000, publishedAt: daysAgo(1 + i), song: false })), // sonido original
      { views: 900_000, publishedAt: daysAgo(3), song: true, ad: true }, // publicidad
    ];
    expect(summarizeVideos([...songs, ...others], DEFAULT_PRICING, now).medianViews).toBe(20_000);
    // Con solo 3 vídeos con canción no se llega a 8: cuentan todos.
    expect(summarizeVideos([...songs.slice(0, 3), ...others], DEFAULT_PRICING, now).videosUsed).toBe(10);
  });
  it("sin factor por país desde el 19/11/2026: todos × 1 (y desde el 06/12 ya no se puede cambiar)", () => {
    expect(audienceFactor("ES")).toBe(1);
    expect(audienceFactor("US")).toBe(1);
    expect(audienceFactor("MX")).toBe(1);
    // AD6 (06/12/2026): ni con un factor guardado en Parámetros cambia el precio.
    expect(audienceFactor("MX", { ...DEFAULT_PRICING, audience_factors: { MX: 0.5 } })).toBe(1);
    // 80.000 views a 1 € de CPM: 80 €, y el creador se mueve entre 32 y 112 € (40–140 %, 13/11/2026).
    const cents = suggestedPriceCents(80_000, true, DEFAULT_PRICING, audienceFactor("ES"))!;
    expect(cents).toBe(8_000);
    expect(creatorPriceBounds(cents)).toEqual({ minCents: 3_200, maxCents: 11_200 });
  });
});

describe("Precio fiel a las views (11/11/2026): mínimo 10 €, sin redondear a 5 €, rango CPM 0,40–1,40 (13/11/2026)", () => {
  const tiktok = (views: number) => [{ platform: "tiktok", median_views_30d: views, verified: true, link_status: "linked" }];
  it("con la mediana mínima para entrar (10.000) el precio es 10 € y el rango 4–14 €", () => {
    const p = creatorPricing(tiktok(10_000), "ES");
    expect(p.confirmed?.cents).toBe(1_000);
    expect(p.bounds).toEqual({ min: 4, max: 14 });
  });
  it("15.000 views: 15 € (antes subía a 30 €) y rango 6–21 €", () => {
    const p = creatorPricing(tiktok(15_000), "ES");
    expect(p.confirmed?.cents).toBe(1_500);
    expect(p.bounds).toEqual({ min: 6, max: 21 });
  });
  it("redondea al euro, no a 5 €: 17.000 views son 17 €", () => {
    expect(suggestedPriceCents(17_000, true)).toBe(1_700);
  });
  it("por debajo de 10 € se queda en el mínimo", () => {
    expect(suggestedPriceCents(6_000, true)).toBe(1_000);
  });
});

describe("mínimo del creador para las contraofertas (16/11/2026)", () => {
  it("CPM 0,40 sobre la mediana, al euro hacia arriba (como creator_min_price_cents)", () => {
    expect(creatorMinCents(100_000)).toBe(4_000);
    expect(creatorMinCents(25_500)).toBe(1_100);
    expect(creatorMinCents(1_000)).toBe(100);
    expect(creatorMinCents(null)).toBeNull();
  });
});

describe("views estimadas del presupuesto con la banda ±0,20 (16/11/2026)", () => {
  it("1.000 € de total: entre 680.272 (CPM 1,47) y 1.492.537 views (CPM 0,67)", () => {
    expect(estimatedViews(100_000)).toEqual({ min: 680_272, max: 1_492_537 });
    expect(estimatedViews(null)).toBeNull();
  });
});
