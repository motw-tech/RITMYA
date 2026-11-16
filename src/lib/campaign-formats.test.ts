import { describe, expect, it } from "vitest";
import { bandsSummary, campaignFormats, contentTypeForFormats, cpmsForFormats, defaultFormatCpms, formatBand, formatMaxCents, formatRangesText, formatsFromInput, parseCpmByFormat, sortFormats } from "@/lib/campaign-formats";
import { DEFAULT_PRICING } from "@/lib/pricing";

const params = { ...DEFAULT_PRICING, round_to_eur: 1, min_eur: 10, max_eur: 1500 };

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

describe("banda del creador por formato", () => {
  it("máximo = precio a CPM + 0,20 con su media (16/11/2026)", () => {
    // 20.000 views: lip sync 0,80 + 0,20 → 20 €; baile 0,90 + 0,20 → 22 €.
    expect(formatMaxCents(20_000, 0.8, params)).toBe(2000);
    expect(formatMaxCents(20_000, 0.9, params)).toBe(2200);
    expect(formatMaxCents(null, 0.8, params)).toBeNull();
  });
  it("mínimo global (10 €): para abajo, lo que quiera", () => {
    expect(formatBand({ median: 20_000, cpm: 0.8, params })).toEqual({ minCents: 1200, maxCents: 2000 });
    // El ejemplo de la reunión: 100.000 views a 0,70 → de 50 a 90 €.
    expect(formatBand({ median: 100_000, cpm: 0.7, params })).toEqual({ minCents: 5000, maxCents: 9000 });
  });
  it("nunca por encima del máximo por vídeo ni de lo libre", () => {
    expect(formatBand({ median: 20_000, cpm: 0.8, campaignMaxCents: 1500, params })).toEqual({ minCents: 1200, maxCents: 1500 });
    expect(formatBand({ median: 20_000, cpm: 0.8, freeCents: 1100, params })).toEqual({ minCents: 1100, maxCents: 1100 });
    expect(formatBand({ median: 20_000, cpm: 0.8, campaignMaxCents: 800, params })).toEqual({ minCents: 800, maxCents: 800 });
  });
  it("sin media o sin CPM, sin banda", () => {
    expect(formatBand({ median: 0, cpm: 0.8, params })).toBeNull();
    expect(formatBand({ median: 20_000, cpm: null, params })).toBeNull();
  });
  it("textos para el creador", () => {
    expect(formatRangesText([{ format: "photo_trend", maxCents: 1600 }, { format: "lipsync", maxCents: null }, { format: "dance_trend", maxCents: 2000 }]).replace(/\u00a0/g, " ")).toBe("Fotos: hasta 16 € · Baile: hasta 20 €");
    expect(formatRangesText([{ format: "photo_trend", minCents: 5000, maxCents: 9000 }]).replace(/ /g, " ")).toBe("Fotos: de 50 a 90 €");
    expect(bandsSummary([{ minCents: 1000, maxCents: 1600 }, null, { minCents: 1000, maxCents: 2000 }])).toEqual({ fromCents: 1000, toCents: 2000 });
    expect(bandsSummary([null])).toBeNull();
  });
});
