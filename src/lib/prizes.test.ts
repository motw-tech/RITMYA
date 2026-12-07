import { describe, expect, it } from "vitest";
import { prizeAmounts, prizePoolCents, prizeRatio, prizeSplit, prizeSplitAddsUp, prizeUnmeasured, ratioText, toStanding, videosBudgetCents } from "@/lib/prizes";
import { cpmMedianFor, cpmPriceCents } from "@/lib/pricing";

const P = { prize_pool_pct: 20, prize_first_pct: 10, prize_second_pct: 6, prize_third_pct: 4 };

describe("bolsa de premios", () => {
  it("reparto y suma", () => {
    expect(prizeSplit(P)).toEqual([10, 6, 4]);
    expect(prizeSplitAddsUp(P)).toBe(true);
    expect(prizeSplitAddsUp({ ...P, prize_third_pct: 5 })).toBe(false);
    // Un reparto que se pasa del % de premios no reparte nada (como prize_settings en SQL).
    expect(prizeSplit({ ...P, prize_first_pct: 15 })).toEqual([]);
    // Los puestos a 0 del final no cuentan.
    expect(prizeSplit({ prize_pool_pct: 20, prize_first_pct: 20, prize_second_pct: 0, prize_third_pct: 0 })).toEqual([20]);
    expect(prizeSplit({ ...P, prize_pool_pct: 0 })).toEqual([]);
  });

  it("importes con floor, como SQL", () => {
    expect(prizePoolCents(100_000, 20)).toBe(20_000);
    expect(prizePoolCents(12_345, 20)).toBe(2_469);
    expect(prizePoolCents(null, 20)).toBeNull();
    expect(prizePoolCents(1000, 0)).toBeNull();
    expect(prizeAmounts(12_345, [10, 6, 4])).toEqual([1_234, 740, 493]);
    // La suma de premios nunca pasa de la reserva.
    expect(prizeAmounts(12_345, [10, 6, 4]).reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(prizePoolCents(12_345, 20)!);
    expect(videosBudgetCents(100_000, 20)).toBe(80_000);
    expect(videosBudgetCents(100_000, null)).toBe(100_000);
  });

  it("proporción, medida tras el cierre y filas", () => {
    expect(prizeRatio(30_000, 10_000)).toBe(3);
    expect(prizeRatio(30_000, 0)).toBeNull();
    // Siempre dos decimales (A6b: 27.500 / 16.660 = 1,65×).
    expect(ratioText(2.45)).toBe("2,45×");
    expect(ratioText(2.4)).toBe("2,40×");
    expect(ratioText(27_500 / 16_660)).toBe("1,65×");
    const pub = "2026-11-01T10:00:00Z";
    const t = new Date(pub).getTime();
    expect(prizeUnmeasured({ measured: false }, null, t)).toBe(false);
    expect(prizeUnmeasured({ measured: false }, pub, t + 0.5 * 86_400_000)).toBe(false);
    expect(prizeUnmeasured({ measured: false }, pub, t + 86_400_000)).toBe(true);
    expect(prizeUnmeasured({ measured: true }, pub, t + 30 * 86_400_000)).toBe(false);
    expect(toStanding({ rank: "1", creator_id: "c", name: null, video_id: "v", views: "100", median_views: 50, ratio: "2.0000", published_at: pub, measured: true, prize_cents: 1000 })).toMatchObject({ rank: 1, name: "Creador", ratio: 2, views: 100 });
  });
});

describe("CPM de la campaña", () => {
  const params = { round_to_eur: 5, min_eur: 30, max_eur: 1500 };
  it("media / 1000 × CPM, redondeo y límites de Parámetros", () => {
    expect(cpmPriceCents(20_000, 5, params)).toBe(10_000); // 100 €
    expect(cpmPriceCents(21_000, 5, params)).toBe(10_500); // 105 €
    expect(cpmPriceCents(1_000, 5, params)).toBe(3_000); // 5 € → mínimo 30 €
    expect(cpmPriceCents(10_000_000, 5, params)).toBe(150_000); // máximo 1.500 €
    expect(cpmPriceCents(null, 5, params)).toBeNull();
    expect(cpmPriceCents(20_000, null, params)).toBeNull();
  });
  it("la media: cuenta vinculada y la red de la propuesta primero", () => {
    const accounts = [
      { platform: "instagram", median_views_30d: 9_000, link_status: "linked" },
      { platform: "tiktok", median_views_30d: 50_000, link_status: "unlinked" },
      { platform: "tiktok", median_views_30d: 20_000, link_status: "linked" },
    ];
    expect(cpmMedianFor(accounts, "tiktok")).toBe(20_000);
    expect(cpmMedianFor(accounts, "instagram")).toBe(9_000);
    expect(cpmMedianFor([], "tiktok")).toBeNull();
  });
});
