import { describe, expect, it } from "vitest";
import { bonusCents, bonusPoolCents, bonusProgress, bonusTargetViews, bonusUnmeasured, daysToBonus } from "@/lib/bonus";
import { cpmCents, videoCost } from "@/lib/campaign-metrics";
import { madridQuarter, previousQuarter, streakCount, viewsPoints } from "@/lib/ranking-rules";

describe("bonus por rendimiento", () => {
  it("ejemplo de la web: 18.000 views de media → objetivo 36.000; 90 € → bonus 27 €", () => {
    expect(bonusTargetViews(18000, 2)).toBe(36000);
    expect(bonusCents(9000, 30)).toBe(2700);
  });
  it("sin mediana o con el bonus desactivado no hay objetivo", () => {
    expect(bonusTargetViews(null, 2)).toBeNull();
    expect(bonusTargetViews(0, 2)).toBeNull();
    expect(bonusCents(9000, 0)).toBeNull();
  });
  it("redondea como SQL y respeta multiplicadores decimales", () => {
    expect(bonusTargetViews(1001, 1.5)).toBe(1502);
    expect(bonusCents(3333, 30)).toBe(1000);
  });
  it("tope de la bolsa de bonus", () => {
    expect(bonusPoolCents(250000, 20)).toBe(50000);
    expect(bonusPoolCents(null, 20)).toBeNull();
  });
  it("progreso y días restantes", () => {
    expect(bonusProgress(18000, 36000)).toBe(0.5);
    expect(bonusProgress(50000, 36000)).toBe(1);
    expect(daysToBonus("2026-11-01T10:00:00Z", 30, new Date("2026-11-04T10:00:00Z"))).toBe(27);
    expect(daysToBonus("2026-09-01T10:00:00Z", 30, new Date("2026-11-04T10:00:00Z"))).toBe(0);
  });
});

describe("CPM real", () => {
  it("coste = precio pagado + bonus cargado", () => {
    expect(videoCost({ status: "approved", earning_id: "e", price_cents: 10000, bonus_status: "granted", bonus_reserved_cents: 3000 })).toBe(13000);
    expect(videoCost({ status: "approved", earning_id: "e", price_cents: 10000, bonus_status: "reserved", bonus_reserved_cents: 3000 })).toBe(10000);
    expect(videoCost({ status: "approved", earning_id: null, price_cents: 10000, bonus_status: null, bonus_reserved_cents: null })).toBe(0);
  });
  it("100 € por 50.000 views = 2 € de CPM", () => {
    expect(cpmCents(10000, 50000)).toBe(200);
    expect(cpmCents(10000, 0)).toBeNull();
  });
});

describe("ranking (#117)", () => {
  it("el trimestre cambia a medianoche de Madrid, no en UTC", () => {
    // 31/12 23:30 UTC = 1/1 00:30 en Madrid: ya es el Q1 del año siguiente.
    expect(madridQuarter(new Date("2026-12-31T23:30:00Z")).key).toBe("2027-Q1");
    expect(madridQuarter(new Date("2026-12-31T22:30:00Z")).key).toBe("2026-Q4");
    expect(madridQuarter(new Date("2027-01-15T12:00:00Z")).start.toISOString()).toBe("2026-12-31T23:00:00.000Z");
    // Verano (UTC+2): el Q3 empieza el 30/6 a las 22:00 UTC.
    expect(madridQuarter(new Date("2026-08-01T00:00:00Z")).start.toISOString()).toBe("2026-06-30T22:00:00.000Z");
    expect(madridQuarter(new Date("2026-08-01T00:00:00Z")).end.toISOString()).toBe("2026-09-30T22:00:00.000Z");
    expect(previousQuarter(new Date("2027-01-15T12:00:00Z")).key).toBe("2026-Q4");
  });
  it("views sobre la mediana de su cuenta vinculada (tope 15); sin mediana, 0", () => {
    expect(viewsPoints(10000, 10000)).toBe(3);
    expect(viewsPoints(20000, 10000)).toBe(8);
    expect(viewsPoints(1_000_000, 10000)).toBe(15);
    expect(viewsPoints(20000, null)).toBe(0);
  });
  it("racha: solo 3 aprobados SEGUIDOS sin incidencias", () => {
    const a = (at: string) => ({ at, kind: "approved" as const });
    const x = (at: string) => ({ at, kind: "incident" as const });
    expect(streakCount([a("1"), a("2"), a("3")])).toBe(1);
    expect(streakCount([a("1"), a("2"), x("3"), a("4"), a("5")])).toBe(0);
    expect(streakCount([a("1"), a("2"), a("3"), a("4"), a("5"), a("6"), x("7"), a("8")])).toBe(2);
    expect(streakCount([x("0"), a("1"), a("2"), a("3")])).toBe(1);
  });
});

describe("bonus sin views medidas (bandeja del admin, B5)", () => {
  const DAY = 86_400_000;
  const now = new Date("2026-12-01T12:00:00Z").getTime();
  const iso = (msAgo: number) => new Date(now - msAgo).toISOString();
  const base = { status: "approved", publication_status: "verified", bonus_status: "reserved", verified_at: null, missing_checks: 0 };
  it("lejos del día del bonus no avisa aunque no haya medición", () => {
    expect(bonusUnmeasured({ ...base, published_at: iso(10 * DAY), views_measured_at: null }, 30, now)).toBe(false);
  });
  it("a 3 días o menos del día sin medición reciente, avisa", () => {
    expect(bonusUnmeasured({ ...base, published_at: iso(28 * DAY), views_measured_at: null }, 30, now)).toBe(true);
    expect(bonusUnmeasured({ ...base, published_at: iso(28 * DAY), views_measured_at: iso(5 * DAY) }, 30, now)).toBe(true);
    expect(bonusUnmeasured({ ...base, published_at: iso(28 * DAY), views_measured_at: iso(DAY / 2) }, 30, now)).toBe(false);
  });
  it("pasado el día, hace falta la medición que pide evaluate_video_bonus", () => {
    // Medido ayer (después del día 29): el bonus se puede decidir.
    expect(bonusUnmeasured({ ...base, published_at: iso(31.5 * DAY), views_measured_at: iso(1 * DAY) }, 30, now)).toBe(false);
    // Medición anterior al día 29 (y de hace más de 2 días): sigue sin decidir.
    expect(bonusUnmeasured({ ...base, published_at: iso(40 * DAY), views_measured_at: iso(12 * DAY) }, 30, now)).toBe(true);
    expect(bonusUnmeasured({ ...base, published_at: iso(31 * DAY), views_measured_at: iso(DAY / 4), missing_checks: 1 }, 30, now)).toBe(true);
  });
  it("solo bonus en juego de publicaciones verificadas", () => {
    expect(bonusUnmeasured({ ...base, bonus_status: "granted", published_at: iso(40 * DAY), views_measured_at: null }, 30, now)).toBe(false);
    expect(bonusUnmeasured({ ...base, publication_status: "removed", published_at: iso(40 * DAY), views_measured_at: null }, 30, now)).toBe(false);
  });
});

describe("baja del creador y bonus perdido (G5, G6)", () => {
  it("el saldo a confirmar no incluye los bonus pendientes (se anulan con la baja)", async () => {
    const { deletionMoney } = await import("@/lib/bonus");
    expect(deletionMoney({ available_cents: 1000, pending_cents: 5000, pending_bonus_cents: 3000, awaiting_publication_cents: 8000, bonus_possible_cents: 2000 })).toEqual({
      balanceCents: 3000,
      availableCents: 1000,
      pendingCents: 2000,
      awaitingCents: 8000,
      lostBonusCents: 5000,
      confirmCents: 11000,
    });
    expect(deletionMoney({}).balanceCents).toBe(0);
  });
  it("lo retenido por revisión de publicación cuenta como saldo sin cobrar", async () => {
    const { deletionMoney } = await import("@/lib/bonus");
    const m = deletionMoney({ available_cents: 1000, held_cents: 2500 });
    expect(m.availableCents).toBe(3500);
    expect(m.confirmCents).toBe(3500);
  });
  it("texto del bonus anulado o perdido con el motivo", async () => {
    const { bonusLostText } = await import("@/lib/bonus");
    expect(bonusLostText("missed", "Verano", "900 views a los 30 días; el objetivo era 20000")).toBe(
      "Tu vídeo en «Verano» no ha conseguido el bonus. 900 views a los 30 días; el objetivo era 20000. Si crees que es un error (por ejemplo, el vídeo sigue publicado o las views no cuadran), escríbenos desde Ayuda y lo revisamos.",
    );
    expect(bonusLostText("void", "Verano", null)).toMatch(/^Tu vídeo en «Verano» se ha quedado sin bonus\. Si crees/);
  });
});
