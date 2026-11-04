import { describe, expect, it } from "vitest";
import { DEFAULT_PRICING, creatorPriceBounds, formatEur, formatMoney, formatNumber, median, proposalRange, suggestedPriceCents } from "@/lib/pricing";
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
});

describe("textos del panel (#106)", () => {
  const vars = { fee_pct: 12, payout_min: 25, payout_days: "del 1 al 15" };
  it("rellena los marcadores", () => {
    expect(fillPanelText("Se descuenta un {fee_pct} % (mínimo {payout_min} €, {payout_days})", vars)).toBe("Se descuenta un 12 % (mínimo 25 €, del 1 al 15)");
  });
  it("corrige el 10 % escrito a mano en textos antiguos", () => {
    expect(fillPanelText("Al retirar se descuenta un 10 % de gestión", vars)).toBe("Al retirar se descuenta un 12 % de gestión");
  });
  it("detecta porcentajes distintos del configurado", () => {
    expect(mismatchedPercents("un 10 % de gestión", 12)).toEqual(["10"]);
    expect(mismatchedPercents("un 12 % de gestión", 12)).toEqual([]);
  });
});
