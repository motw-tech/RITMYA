import { describe, expect, it } from "vitest";
import { creatorGetsCents, tierFor, tierRangeCents } from "@/lib/cpm-tiers";

/**
 * Hoja «Calculadora» del Excel «RITMYA · Rangos de CPM por formato» (19/11/2026), al euro como la enseña: views →
 * [baile mín., baile máx., lip sync mín., lip sync máx., fotos mín., fotos máx.]. Con menos de 20.000 views el Excel dice
 * 0 €: aquí es 1 €, porque no se puede proponer gratis.
 */
const EXCEL: [number, number[]][] = [
  [10_000, [1, 20, 1, 18, 1, 16]],
  [20_000, [3, 24, 3, 22, 2, 19]],
  [30_000, [5, 36, 4, 33, 4, 29]],
  [39_000, [6, 47, 5, 43, 5, 37]],
  [42_000, [6, 48, 6, 44, 5, 38]],
  [50_000, [8, 55, 7, 50, 6, 45]],
  [74_000, [11, 81, 10, 74, 9, 67]],
  [76_000, [19, 83, 17, 75, 15, 68]],
  [100_000, [25, 90, 23, 80, 20, 70]],
  [149_000, [37, 134, 34, 119, 30, 104]],
  [151_000, [38, 135, 35, 120, 30, 105]],
  [200_000, [50, 160, 46, 140, 40, 130]],
  [299_000, [75, 239, 69, 209, 60, 194]],
  [301_000, [75, 240, 69, 210, 60, 195]],
  [500_000, [75, 350, 69, 325, 60, 275]],
];

describe("tierRangeCents (Excel de rangos por formato)", () => {
  it.each(EXCEL)("%i views", (views, [bMin, bMax, lMin, lMax, fMin, fMax]) => {
    expect(tierRangeCents(views, "dance_trend")).toEqual({ minCents: bMin * 100, maxCents: bMax * 100 });
    expect(tierRangeCents(views, "lipsync")).toEqual({ minCents: lMin * 100, maxCents: lMax * 100 });
    expect(tierRangeCents(views, "photo_trend")).toEqual({ minCents: fMin * 100, maxCents: fMax * 100 });
  });

  it("al subir de tramo el precio nunca baja", () => {
    for (const f of ["dance_trend", "lipsync", "photo_trend"] as const) {
      let prev = { minCents: 0, maxCents: 0 };
      for (let v = 1_000; v <= 1_000_000; v += 1_000) {
        const r = tierRangeCents(v, f)!;
        expect(r.minCents).toBeGreaterThanOrEqual(prev.minCents);
        expect(r.maxCents).toBeGreaterThanOrEqual(prev.maxCents);
        expect(r.maxCents).toBeGreaterThanOrEqual(r.minCents);
        prev = r;
      }
    }
  });

  it("sin mediana no hay rango", () => {
    expect(tierRangeCents(null, "dance_trend")).toBeNull();
    expect(tierRangeCents(0, "lipsync")).toBeNull();
  });

  it("tramos en sus límites", () => {
    expect(tierFor(19_999, "dance_trend")).toBeNull();
    expect(tierFor(20_000, "dance_trend")?.from).toBe(20_000);
    expect(tierFor(74_999, "lipsync")?.from).toBe(40_000);
    expect(tierFor(75_000, "lipsync")?.from).toBe(75_000);
    expect(tierFor(5_000_000, "photo_trend")?.from).toBe(300_000);
  });

  it("el creador cobra lo que pide −10 % (captura del onboarding: pide 27 €, cobra 24,30 €)", () => {
    expect(creatorGetsCents(2700)).toBe(2430);
  });
});
