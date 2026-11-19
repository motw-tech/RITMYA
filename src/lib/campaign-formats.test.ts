import { describe, expect, it } from "vitest";
import { bandsSpan, campaignFormats, contentTypeForFormats, cpmsForFormats, defaultFormatCpms, formatBand, formatRangesText, formatsFromInput, parseCpmByFormat, pricingFormat, rangeText, sortFormats } from "@/lib/campaign-formats";
import { DEFAULT_PRICING } from "@/lib/pricing";

/** Los importes llevan un espacio no separable antes del «€». */
const nb = (s: string) => s.replace(/ /g, " ");

describe("formatos de campaña", () => {
  it("ordena, quita repetidos y lo desconocido", () => {
    expect(sortFormats(["dance_trend", "lipsync", "dance_trend", "karaoke", "other"])).toEqual(["lipsync", "dance_trend"]);
    expect(formatsFromInput("dance_trend, photo_trend")).toEqual(["photo_trend", "dance_trend"]);
    expect(formatsFromInput(undefined)).toEqual([]);
  });
  it("las campañas anteriores usan su tipo", () => {
    expect(campaignFormats({ formats: [], content_type: "lipsync" })).toEqual(["lipsync"]);
    expect(campaignFormats({ formats: null, content_type: "other" })).toEqual([]);
    expect(campaignFormats({ formats: ["photo_trend", "dance_trend"], content_type: "other" })).toEqual(["photo_trend", "dance_trend"]);
  });
  it("formato del precio: el de la propuesta, el único de la campaña o baile", () => {
    expect(pricingFormat("lipsync", { formats: ["photo_trend"] })).toBe("lipsync");
    expect(pricingFormat(null, { formats: ["photo_trend"] })).toBe("photo_trend");
    expect(pricingFormat(null, { formats: [], content_type: "lipsync" })).toBe("lipsync");
    expect(pricingFormat(undefined, { formats: ["photo_trend", "dance_trend"] })).toBe("dance_trend");
    expect(pricingFormat(null, { formats: null, content_type: "other" })).toBe("dance_trend");
  });
  it("tipo antiguo: el formato si es uno, «otro» si son varios", () => {
    expect(contentTypeForFormats(["lipsync"])).toBe("lipsync");
    expect(contentTypeForFormats(["lipsync", "dance_trend"])).toBe("other");
    expect(contentTypeForFormats([], "dance_trend")).toBe("dance_trend");
  });
});

describe("CPM por formato", () => {
  it("por defecto 0,70 / 0,80 / 0,90 (Parámetros)", () => {
    expect(defaultFormatCpms()).toEqual({ photo_trend: 0.7, lipsync: 0.8, dance_trend: 0.9 });
    expect(defaultFormatCpms({ ...DEFAULT_PRICING, cpm_lipsync: 1.1 }).lipsync).toBe(1.1);
  });
  it("lee el jsonb y rellena los que falten", () => {
    expect(parseCpmByFormat({ lipsync: 0.85, other: 3, photo_trend: "0.7" })).toEqual({ lipsync: 0.85, photo_trend: 0.7 });
    expect(parseCpmByFormat(null)).toBeNull();
    expect(cpmsForFormats(["photo_trend", "dance_trend"], { photo_trend: 0.75 })).toEqual({ photo_trend: 0.75, dance_trend: 0.9 });
  });
});

describe("banda del creador por formato (tramos del 19/11/2026)", () => {
  it("el rango de su tramo de views, sin mirar el CPM de la campaña", () => {
    // 20.000 views: lip sync de 3 € (2,80) a 22 €; 100.000 en baile, de 25 a 90 €.
    expect(formatBand({ median: 20_000, format: "lipsync" })).toEqual({ minCents: 300, maxCents: 2200 });
    expect(formatBand({ median: 100_000, format: "dance_trend" })).toEqual({ minCents: 2500, maxCents: 9000 });
  });
  it("nunca por encima del máximo por vídeo ni de lo libre", () => {
    expect(formatBand({ median: 20_000, format: "lipsync", campaignMaxCents: 1500 })).toEqual({ minCents: 300, maxCents: 1500 });
    expect(formatBand({ median: 20_000, format: "lipsync", freeCents: 1100 })).toEqual({ minCents: 300, maxCents: 1100 });
    expect(formatBand({ median: 100_000, format: "dance_trend", campaignMaxCents: 2000 })).toEqual({ minCents: 2000, maxCents: 2000 });
  });
  it("sin media, sin banda", () => {
    expect(formatBand({ median: 0, format: "lipsync" })).toBeNull();
    expect(formatBand({ median: null, format: "dance_trend" })).toBeNull();
  });
  it("textos para el creador", () => {
    expect(nb(formatRangesText([{ format: "photo_trend", minCents: 400, maxCents: 2900 }, { format: "lipsync", minCents: null, maxCents: null }, { format: "dance_trend", minCents: 500, maxCents: 3600 }]))).toBe("Fotos: de 4 a 29 € · Baile: de 5 a 36 €");
    expect(nb(rangeText(2000, 2000))).toBe("20 €");
    expect(bandsSpan([{ minCents: 1200, maxCents: 1600 }, null, { minCents: 1000, maxCents: 2000 }])).toEqual({ minCents: 1000, maxCents: 2000 });
    expect(bandsSpan([null])).toBeNull();
  });
});
