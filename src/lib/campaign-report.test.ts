import { describe, expect, it } from "vitest";
import { campaignReportKpis, isPublishedVideo, reportInvestmentShown, reportVideoRows, viewsByPlatform, viewsByPublicationDay, type ReportVideo } from "@/lib/campaign-report";

let n = 0;
const video = (over: Partial<ReportVideo> = {}): ReportVideo => ({
  id: `v${++n}`,
  creator_id: "c1",
  platform: "tiktok",
  status: "approved",
  publication_status: "verified",
  published_url: "https://www.tiktok.com/@a/video/1",
  published_at: "2026-11-02T10:00:00Z",
  created_at: "2026-11-01T10:00:00Z",
  views: 1000,
  views_7d: null,
  views_30d: null,
  likes: null,
  comments: null,
  shares: null,
  earning_id: "e1",
  price_cents: 5000,
  bonus_status: null,
  bonus_reserved_cents: null,
  ...over,
});

describe("KPIs del informe de campaña", () => {
  it("cuenta aprobados, publicados, creadores, views e inversión con premios; CPM = inversión / views × 1.000", () => {
    const k = campaignReportKpis(
      [
        video({ views: 10_000, views_7d: 8000, likes: 300 }),
        video({ creator_id: "c2", views: 30_000, views_7d: 20_000, views_30d: 29_000, likes: 700, comments: 12 }),
        video({ creator_id: "c2", publication_status: "pending", views: null, earning_id: null }),
        video({ creator_id: "c3", status: "rejected", views: 99_999 }),
      ],
      { prizesAwardedCents: 2000 },
    );
    expect(k.approved).toBe(3);
    expect(k.published).toBe(2);
    expect(k.creators).toBe(2);
    expect(k.views).toBe(40_000);
    // A6c: un solo criterio de medida (el de los premios); ya no se suman las views a 7 y 30 días.
    expect(k.views7d).toBeNull();
    expect(k.views30d).toBeNull();
    expect(k.likes).toBe(1000);
    expect(k.comments).toBe(12);
    expect(k.shares).toBeNull();
    // El borrador aprobado sin pagar (sin earning_id) no cuenta como pagado.
    expect(k.videosCents).toBe(10_000);
    expect(k.prizesCents).toBe(2000);
    expect(k.investmentCents).toBe(12_000);
    expect(k.cpmCents).toBe(300);
  });

  it("sin views no hay CPM ni medidas a 7/30 días", () => {
    const k = campaignReportKpis([video({ publication_status: "pending", views: null })]);
    expect(k.views).toBe(0);
    expect(k.cpmCents).toBeNull();
    expect(k.views7d).toBeNull();
    expect(k.prizesCents).toBe(0);
  });

  it("los bonus cargados suman a lo pagado por el vídeo", () => {
    expect(campaignReportKpis([video({ bonus_status: "granted", bonus_reserved_cents: 1500 })]).videosCents).toBe(6500);
  });
});

describe("serie por día de publicación", () => {
  it("agrupa por día de Madrid, ordena y acumula; ignora los no publicados", () => {
    const days = viewsByPublicationDay([
      video({ published_at: "2026-11-03T09:00:00Z", views: 500 }),
      // 23:30 UTC del 1 = 00:30 del 2 en Madrid.
      video({ published_at: "2026-11-01T23:30:00Z", views: 100 }),
      video({ published_at: "2026-11-02T12:00:00Z", views: 200 }),
      video({ publication_status: "pending", published_at: null, views: null }),
      video({ status: "cancelled", published_at: "2026-11-02T12:00:00Z", views: 9999 }),
    ]);
    expect(days).toEqual([
      { day: "2026-11-02", videos: 2, views: 300, cumulativeViews: 300 },
      { day: "2026-11-03", videos: 1, views: 500, cumulativeViews: 800 },
    ]);
  });

  it("por red, de más a menos views", () => {
    expect(viewsByPlatform([video({ views: 100 }), video({ platform: "instagram", views: 900 }), video({ views: 50 })])).toEqual([
      { platform: "instagram", videos: 1, views: 900 },
      { platform: "tiktok", videos: 2, views: 150 },
    ]);
  });
});

describe("tabla de vídeos", () => {
  it("solo aprobados, de más a menos views y los sin medir al final", () => {
    const rows = reportVideoRows([video({ id: "a", views: 10 }), video({ id: "b", views: null, publication_status: "pending" }), video({ id: "c", views: 500 }), video({ id: "d", status: "rejected" })]);
    expect(rows.map((r) => r.id)).toEqual(["c", "a", "b"]);
  });

  it("publicado = aprobado con la publicación comprobada (o quitada después)", () => {
    expect(isPublishedVideo({ status: "approved", publication_status: "removed" })).toBe(true);
    expect(isPublishedVideo({ status: "approved", publication_status: "submitted" })).toBe(false);
    expect(isPublishedVideo({ status: "submitted", publication_status: "verified" })).toBe(false);
  });
});

describe("reportInvestmentShown (Inversión del artista, auditoría de Joan 05/12/2026)", () => {
  it("vídeos y premios con la misma regla que el saldo: neto ÷ (1 − %)", () => {
    // NOSVAMOSDEAQUÍ: 233,67 € netos de vídeos y 50 € de premios al 20 % → 292,09 € + 62,50 €.
    expect(reportInvestmentShown(23367, 5000, 20)).toEqual({ videos: 29209, prizes: 6250, total: 35459 });
  });
  it("sin premios ni servicio, el neto tal cual", () => {
    expect(reportInvestmentShown(10000, 0, 0)).toEqual({ videos: 10000, prizes: 0, total: 10000 });
  });
});
