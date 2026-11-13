import { describe, expect, it } from "vitest";
import { campaignServices, contentTypeInfo, DEFAULT_SERVICE_PRICES, serviceFeesCents, servicesFromForm, servicesRow } from "@/lib/campaign-services";
import { briefProblem, campaignContentRow, campaignContentSchema, formatsProblem } from "@/lib/campaign-form";

describe("servicios de Ritmya con cuota fija", () => {
  it("elegir creadores: 100 € por cada 1.000 € de bolsa en bruto, mínimo 100 €", () => {
    expect(serviceFeesCents(DEFAULT_SERVICE_PRICES, { select: true }, 500_000)).toEqual({ select: 50_000, total: 50_000 });
    expect(serviceFeesCents(DEFAULT_SERVICE_PRICES, { select: true }, 50_000)).toEqual({ select: 10_000, total: 10_000 });
    expect(serviceFeesCents(DEFAULT_SERVICE_PRICES, { select: true }, null)).toEqual({ select: 10_000, total: 10_000 });
  });
  it("trend y perfiles + contenido a precio fijo; se suman (perfiles y contenido van juntos por un solo precio)", () => {
    expect(serviceFeesCents(DEFAULT_SERVICE_PRICES, { select: true, trend: true, review: true }, 200_000)).toEqual({ trend: 10_000, review: 10_000, total: 20_000 });
    expect(serviceFeesCents(DEFAULT_SERVICE_PRICES, {}, 200_000)).toEqual({ total: 0 });
  });
  it("casillas del formulario → columnas de la campaña y vuelta", () => {
    const choice = servicesFromForm({ svc_select: "on", svc_review: "on" });
    expect(choice).toEqual({ select: true, trend: false, review: true });
    expect(servicesRow(choice)).toEqual({ selection_mode: "ritmya", review_mode: "ritmya", trend_by_ritmya: false });
    expect(campaignServices(servicesRow(choice))).toEqual(choice);
  });
  it("tipo de campaña: etiqueta e icono, lo desconocido es «Otro»", () => {
    expect(contentTypeInfo("dance_trend").label).toBe("Trend de baile");
    expect(contentTypeInfo("lipsync").icon).toBe("mic");
    expect(contentTypeInfo(null).key).toBe("other");
    expect(contentTypeInfo("raro").label).toBe("Otro");
  });
  it("el formulario acepta varios formatos (13/11/2026) y el tipo antiguo sale de ellos", () => {
    const one = campaignContentSchema.parse({ name: "Prueba", formats: "photo_trend" });
    expect(one.formats).toEqual(["photo_trend"]);
    expect(campaignContentRow(one).content_type).toBe("photo_trend");
    const two = campaignContentSchema.parse({ name: "Prueba", formats: "dance_trend,lipsync" });
    expect(two.formats).toEqual(["lipsync", "dance_trend"]);
    expect(campaignContentRow(two).content_type).toBe("other");
    expect(campaignContentSchema.parse({ name: "Prueba" }).formats).toEqual([]);
    expect(campaignContentSchema.safeParse({ name: "Prueba", formats: "karaoke" }).success).toBe(false);
  });
  it("las campañas nuevas necesitan un formato; las anteriores sin formatos pueden seguir sin él", () => {
    expect(formatsProblem([])).not.toBeNull();
    expect(formatsProblem([], ["lipsync"])).not.toBeNull();
    expect(formatsProblem([], [])).toBeNull();
    expect(formatsProblem(["lipsync"])).toBeNull();
  });
  it("con «Creadme el trend» el brief no es obligatorio", () => {
    expect(briefProblem("")).not.toBeNull();
    expect(briefProblem("", { trendByRitmya: true })).toBeNull();
  });

  it("panel del artista: tres opciones (audios del 10/11/2026)", () => {
    expect(servicesFromForm({ svc_option: "all" })).toEqual({ select: true, trend: true, review: true, all: true });
    expect(servicesFromForm({ svc_option: "trend" })).toEqual({ select: false, trend: true, review: false });
    expect(servicesFromForm({ svc_option: "profiles" })).toEqual({ select: true, trend: false, review: true });
    expect(servicesFromForm({ svc_option: "none" })).toEqual({ select: false, trend: false, review: false });
    expect(serviceFeesCents(DEFAULT_SERVICE_PRICES, servicesFromForm({ svc_option: "profiles" }), 500_000)).toEqual({ review: 10_000, total: 10_000 });
  });

  it("«Hacedlo todo por mí»: los tres servicios a precio cerrado (reunión del 09/11/2026)", () => {
    const choice = servicesFromForm({ svc_all: "on", svc_select: "" });
    expect(choice).toEqual({ select: true, trend: true, review: true, all: true });
    expect(serviceFeesCents(DEFAULT_SERVICE_PRICES, choice, 500_000)).toEqual({ all: 15_000, total: 15_000 });
    expect(campaignServices({ selection_mode: "ritmya", review_mode: "ritmya", trend_by_ritmya: true, service_fees: { all: 17_500 } }).all).toBe(true);
    expect(campaignServices({ selection_mode: "ritmya", review_mode: "artist", trend_by_ritmya: false, service_fees: { select: 10_000 } }).all).toBeUndefined();
  });
});
