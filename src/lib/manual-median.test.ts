import { describe, expect, it } from "vitest";
import { keepManualMedian, manualMedianMark } from "@/lib/manual-median";

const at = "2026-12-21T20:20:09Z";
const now = "2026-12-28T05:00:00Z";
const reading = { followers: 80_000, median_views_30d: 8_338, verified: false };

describe("keepManualMedian", () => {
  const manual = { median_views_30d: 58_743, median_manual_at: at, verified: true };
  it("una lectura automática no cambia la mediana puesta a mano, pero sí los seguidores", () => {
    expect(keepManualMedian(reading, manual, { sameAccount: true })).toEqual({ followers: 80_000, median_views_30d: 58_743, verified: true });
  });
  it("sin mediana a mano (o cuenta nueva) se guarda la lectura", () => {
    expect(keepManualMedian(reading, { ...manual, median_manual_at: null }, { sameAccount: true })).toEqual(reading);
    expect(keepManualMedian(reading, null, { sameAccount: false })).toEqual(reading);
  });
  it("otra cuenta o volver a la lectura automática quitan la marca", () => {
    expect(keepManualMedian(reading, manual, { sameAccount: false })).toEqual({ ...reading, median_manual_at: null });
    expect(keepManualMedian(reading, manual, { sameAccount: true, release: true })).toEqual({ ...reading, median_manual_at: null });
  });
});

describe("manualMedianMark", () => {
  const before = { handle: "izaanperzz_", median_views_30d: 8_338, median_manual_at: null };
  it("cambiar la mediana la fija; guardar sin cambiarla, no", () => {
    expect(manualMedianMark(before, { handle: "izaanperzz_", median_views_30d: 58_743 }, now)).toBe(now);
    expect(manualMedianMark(before, { handle: "izaanperzz_", median_views_30d: 8_338 }, now)).toBeNull();
  });
  it("ya fijada: guardar otra cosa la mantiene; vaciarla o cambiar de usuario la suelta", () => {
    const fixed = { ...before, median_views_30d: 58_743, median_manual_at: at };
    expect(manualMedianMark(fixed, { handle: "Izaanperzz_", median_views_30d: 58_743 }, now)).toBe(at);
    expect(manualMedianMark(fixed, { handle: "izaanperzz_", median_views_30d: null }, now)).toBeNull();
    expect(manualMedianMark(fixed, { handle: "otro", median_views_30d: 58_743 }, now)).toBeNull();
  });
});
