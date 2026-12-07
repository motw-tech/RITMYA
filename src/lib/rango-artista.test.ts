import { describe, expect, it } from "vitest";
import { campaignBandFormats, rangeText } from "@/lib/campaign-formats";
import { fromOrgPrice, minOrgCounterEur, toOrgPrice, toOrgRange } from "@/lib/economics";
import { DEFAULT_PRICING, proposalRangeFor } from "@/lib/pricing";

/**
 * El artista ve el mismo rango que el creador, en bruto con su % de servicio (pruebas en el navegador, 01/12/2026:
 * en una campaña antigua sin CPM el creador veía 5–16 € y el artista «de 2 a 24 €», los tramos por formato).
 */
describe("rango de una propuesta: creador y artista", () => {
  it("campaignBandFormats: sin ningún CPM no hay bandas por formato (rango de siempre)", () => {
    expect(campaignBandFormats({ cpm_by_format: null, cpm_eur: null, formats: ["dance_trend", "lipsync"] })).toEqual([]);
    expect(campaignBandFormats({ cpm_by_format: null, cpm_eur: 2, formats: ["lipsync"] })).toEqual(["lipsync"]);
    expect(campaignBandFormats({ cpm_by_format: null, cpm_eur: 2, formats: ["dance_trend", "lipsync"] })).toEqual(["dance_trend"]);
    expect(campaignBandFormats({ cpm_by_format: { dance_trend: 3, lipsync: 0 }, cpm_eur: null, formats: ["dance_trend", "lipsync"] })).toEqual(["dance_trend"]);
  });

  it("campaña antigua sin CPM: el artista ve el rango del creador en bruto", () => {
    const campaign = { suggested_min_cents: null, suggested_max_cents: null };
    const accounts = [{ platform: "tiktok", median_views_30d: 20_000, verified: true, link_status: "linked" }];
    const creator = proposalRangeFor(accounts, "ES", "tiktok", campaign, null, DEFAULT_PRICING);
    expect(creator.confirmed).toBe(true);
    // Sin % de servicio, exactamente el mismo rango.
    const same = toOrgRange(creator, 0);
    expect([same.minCents, same.maxCents]).toEqual([creator.minCents, creator.maxCents]);
    // Con un 20 %: cada extremo con su %, sin redondear.
    const gross = toOrgRange(creator, 20);
    expect(gross.minCents).toBe(toOrgPrice(creator.minCents, 20));
    expect(gross.maxCents).toBe(toOrgPrice(creator.maxCents, 20));
  });

  it("toOrgRange: 5–16 € netos con un 20 % se ven como de 6,25 a 20 € (lo que se le descontaría)", () => {
    const r = toOrgRange({ minCents: 500, maxCents: 1600 }, 20);
    expect(r).toEqual({ minCents: 625, maxCents: 2000, recommendedCents: 1300 });
    expect(rangeText(r.minCents, r.maxCents)).toMatch(/^de 6,25 a 20\s?€$/);
  });

  it("toOrgRange: el mínimo nunca pasa del máximo", () => {
    const r = toOrgRange({ minCents: 1010, maxCents: 1010 }, 5);
    expect(r.minCents).toBeLessThanOrEqual(r.maxCents);
  });
});

describe("rango del seed (pruebas del 01/12/2026): el creador ve de 1 a 20 €", () => {
  it("el artista con un 20 % ve de 1,25 a 25 €, no «de 2 a 25 €»", () => {
    const r = toOrgRange({ minCents: 100, maxCents: 2000 }, 20);
    expect(rangeText(r.minCents, r.maxCents)).toMatch(/^de 1,25 a 25\s?€$/);
    // El recomendado, en euros enteros dentro del rango.
    expect(r.recommendedCents % 100).toBe(0);
    expect(r.recommendedCents).toBeGreaterThanOrEqual(r.minCents);
    expect(r.recommendedCents).toBeLessThanOrEqual(r.maxCents);
  });

  it("minOrgCounterEur: el suelo de 1 € neto, en euros enteros con el %", () => {
    expect(minOrgCounterEur(0)).toBe(1);
    expect(minOrgCounterEur(20)).toBe(2);
    expect(minOrgCounterEur(null)).toBe(1);
    // Lo mínimo que se puede escribir pasa el suelo del creador.
    for (const pct of [0, 5, 10, 20, 35, 50]) expect(fromOrgPrice(minOrgCounterEur(pct) * 100, pct)).toBeGreaterThanOrEqual(100);
  });
});
