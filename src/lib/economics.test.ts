import { describe, expect, it } from "vitest";
import { artistPriceCents, campaignBar, campaignSpentShownCents, campaignLeftNet, fromOrgGross, orgCpmToNet, orgInputToNet, orgTxShownCents, toOrgGross, toOrgGrossCpm, toOrgGrossParts, creatorFacingBudget, creatorShareCents, deliveryLabel, prizeReservedCents, toCreatorView, serviceFee, split, videoPrice, videosInBudget, withdrawFee } from "@/lib/economics";

describe("split", () => {
  it("modelo actual: el creador cobra el precio y la bolsa paga exactamente eso", () => {
    const s = split(10000, 0, 0);
    expect(s.creator_net_cents).toBe(10000);
    expect(s.artist_total_cents).toBe(10000);
    expect(s.viralizamos_cents).toBe(0);
  });
  it("modelo antiguo (10 % / 20 %): el artista pagaba precio × 1,10 / 0,80", () => {
    expect(split(10000, 10, 20).artist_total_cents).toBe(13750);
  });
});

describe("comisiones", () => {
  it("servicio al artista: 3.000 € al 20 % → 600 € de servicio y 2.400 € de saldo", () => {
    expect(serviceFee(300000, 20)).toEqual({ fee_cents: 60000, net_cents: 240000 });
  });
  it("gestión al retirar: 205 € al 10 % → 20,50 € y 184,50 €", () => {
    expect(withdrawFee(20500, 10)).toEqual({ fee_cents: 2050, net_cents: 18450 });
  });
});

describe("videoPrice (#42)", () => {
  const app = { id: "a", status: "accepted", agreed_cents: 15000, campaign_id: "c", creator_id: "u" };
  const video = { status: "submitted", price_cents: 10000, application_id: "a", campaign_id: "c", creator_id: "u" };
  it("un vídeo pendiente cobra el precio acordado, no el que trae el vídeo", () => {
    expect(videoPrice(video, app)).toBe(15000);
  });
  it("sin propuesta aceptada del mismo creador y campaña no hay precio", () => {
    expect(videoPrice(video, { ...app, status: "countered" })).toBeNull();
    expect(videoPrice(video, { ...app, campaign_id: "otra" })).toBeNull();
    expect(videoPrice(video, { ...app, creator_id: "otro" })).toBeNull();
    expect(videoPrice(video, null)).toBeNull();
  });
  it("un vídeo aprobado muestra el importe congelado al aprobar", () => {
    expect(videoPrice({ ...video, status: "approved", price_cents: 12000 }, app)).toBe(12000);
  });
});

describe("bolsa y plazos", () => {
  it("cuántos vídeos caben", () => {
    expect(videosInBudget(100000, 15000)).toBe(6);
    expect(videosInBudget(null, 15000)).toBeNull();
  });
  it("bolsa para creadores", () => {
    expect(creatorFacingBudget(250000, 20)).toBe(200000);
    expect(creatorFacingBudget(250000)).toBe(250000);
  });
  it("etiquetas de plazo", () => {
    expect(deliveryLabel(1)).toBe("24 horas");
    expect(deliveryLabel(7)).toBe("1 semana");
    expect(deliveryLabel(10)).toBe("10 días");
  });
});

describe("prizeReservedCents (#423, igual que campaign_prize_reserved)", () => {
  const base = { budget_cents: 30000, prize_pool_pct: 20, prizes_settled_at: null, status: "active" };
  it("reserva el % de la bolsa en campañas publicadas sin repartir", () => {
    expect(prizeReservedCents(base)).toBe(6000);
    expect(prizeReservedCents({ ...base, status: "paused" })).toBe(6000);
  });
  it("no reserva nada sin publicar, ya repartida, sin bolsa o sin %", () => {
    expect(prizeReservedCents({ ...base, status: "pending_review" })).toBe(0);
    expect(prizeReservedCents({ ...base, prizes_settled_at: "2026-11-06T00:00:00Z" })).toBe(0);
    expect(prizeReservedCents({ ...base, budget_cents: null })).toBe(0);
    expect(prizeReservedCents({ ...base, prize_pool_pct: null })).toBe(0);
  });
  it("redondea hacia abajo como floor() en SQL", () => {
    expect(prizeReservedCents({ ...base, budget_cents: 33333 })).toBe(6666);
  });
});

describe("sobreprecio al creador (reunión 06/11/2026)", () => {
  it("la bolsa paga el precio + 10 % y el creador recibe su precio", () => {
    expect(artistPriceCents(10000, 10)).toBe(11000);
    expect(creatorShareCents(11000, 10)).toBe(10000);
    expect(creatorShareCents(13200, 10)).toBe(12000);
  });
  it("propuestas antiguas (sin %) no cambian", () => {
    expect(creatorShareCents(9000, null)).toBe(9000);
    expect(creatorShareCents(null, 10)).toBeNull();
  });
  it("toCreatorView convierte los tres importes de la propuesta", () => {
    expect(toCreatorView({ proposed_cents: 11000, counter_cents: 9900, agreed_cents: 9900, markup_pct: 10 })).toEqual({ proposed_cents: 10000, counter_cents: 9000, agreed_cents: 9000, markup_pct: 10, net_cents: 9000 });
    // Comisión del 10 % al creador (11/11/2026): propone 100 €, la bolsa paga 100 € y le llegan 90 €.
    expect(toCreatorView({ proposed_cents: 10000, counter_cents: null, agreed_cents: 10000, markup_pct: 0, creator_fee_pct: 10 }).net_cents).toBe(9000);
  });
});

describe("vista del artista en bruto (reunión 06/11/2026)", () => {
  it("toOrgGross y fromOrgGross", () => {
    expect(toOrgGross(80000, 20)).toBe(100000);
    expect(fromOrgGross(100000, 20)).toBe(80000);
    expect(toOrgGross(null, 20)).toBeNull();
  });
  it("orgInputToNet conserva el guardado si no cambia lo que ve el artista", () => {
    // 333 € netos al 17 % se ven como 401,20 €: reenviar 401,20 € no los cambia.
    expect(orgInputToNet(toOrgGross(33300, 17), 33300, 17)).toBe(33300);
    expect(orgInputToNet(100000, 33300, 20)).toBe(80000);
    expect(orgInputToNet(null, 33300, 20)).toBeNull();
    expect(orgInputToNet(100000, null, 0)).toBe(100000);
  });
  it("CPM en bruto y vuelta", () => {
    expect(toOrgGrossCpm(4, 20)).toBe(5);
    expect(orgCpmToNet(5, null, 20)).toBe(4);
    expect(orgCpmToNet(toOrgGrossCpm(3.33, 17), 3.33, 17)).toBe(3.33);
    expect(toOrgGrossCpm(null, 20)).toBeNull();
  });
  it("orgTxShownCents: ingresos por lo pagado, sin servicio y el resto en bruto", () => {
    expect(orgTxShownCents({ kind: "deposit", amount_cents: 300000 }, null, 20)).toBe(300000);
    expect(orgTxShownCents({ kind: "fee", amount_cents: -60000 }, null, 20)).toBeNull();
    expect(orgTxShownCents({ kind: "charge", amount_cents: -8000 }, null, 20)).toBe(-10000);
    expect(orgTxShownCents({ kind: "adjustment", amount_cents: -300000, reversal_of: "x" }, "deposit", 20)).toBe(-300000);
    expect(orgTxShownCents({ kind: "adjustment", amount_cents: 60000, reversal_of: "y" }, "fee", 20)).toBeNull();
    expect(orgTxShownCents({ kind: "adjustment", amount_cents: 8000 }, null, 20)).toBe(10000);
    // Servicios contratados (cuota fija): se cobran en neto y se ven en bruto (300 € de cuota → 240 € netos).
    expect(orgTxShownCents({ kind: "service_fee", amount_cents: -24000 }, null, 20)).toBe(-30000);
  });
});

describe("premios sobre el total (10/11/2026)", () => {
  it("campaña de 1.000 € al 20 %: 200 € de servicio y 50 € de premios", async () => {
    const { estimateCampaign } = await import("./site-economics");
    const e = estimateCampaign(1000, 20, 50, 1, { poolPct: 5, split: [2.5, 1.5, 1] });
    expect(e.feeEur).toBe(200);
    expect(e.prizeReservedEur).toBe(50);
    expect(e.prizesEur).toEqual([25, 15, 10]);
  });
  it("el ejemplo de la web: 1.500 € y 80 € por vídeo (lo que ve el artista) → 17 vídeos", async () => {
    const { estimateCampaign } = await import("./site-economics");
    const e = estimateCampaign(1500, 20, 80, 1, { poolPct: 5, split: [2.5, 1.5, 1] });
    expect(e.feeEur).toBe(300);
    expect(e.prizeReservedEur).toBe(75);
    // Libre para vídeos: 1.500 − 300 − 75 = 1.125 €; 80 € del artista son 64 € del creador (80 × 0,80, lo mismo que se
    // le descontaría; antes 80 ÷ 1,20 = 66,67 €) → 17 vídeos.
    expect(e.videos).toBe(17);
    expect(Math.round(e.views / 1000)).toBe(1088);
  });
});

describe("Precios y comisiones del 12/11/2026 (docs/precios-y-comisiones.md)", () => {
  it("presupuesto: 1.000 € del artista → 800 € de campaña (20 % del total para Ritmya), y se ven 1.000 €", async () => {
    const { fromOrgGross, toOrgGross } = await import("@/lib/economics");
    expect(fromOrgGross(100_000, 20)).toBe(80_000);
    expect(toOrgGross(80_000, 20)).toBe(100_000);
  });
  it("precio: el creador propone 100 € → el artista ve 125 €, lo mismo que se le descuenta, y al creador le llegan 90 €", async () => {
    const { creatorNetCents, toOrgPrice, fromOrgPrice, orgTxShownCents } = await import("@/lib/economics");
    expect(toOrgPrice(10_000, 20)).toBe(12_500);
    expect(fromOrgPrice(12_500, 20)).toBe(10_000);
    expect(creatorNetCents(10_000, 0, 10)).toBe(9_000);
    // Auditoría de Joan (05/12/2026): Biglucasn pidió 50 €; el artista veía 60 € y se le descontaban 62,50 €.
    expect(toOrgPrice(5_000, 20)).toBe(6_250);
    expect(orgTxShownCents({ kind: "charge", amount_cents: -5_000 }, null, 20)).toBe(-toOrgPrice(5_000, 20));
    // Con cualquier %, el precio que ve y el cargo de su saldo son la misma cifra.
    for (const pct of [0, 10, 15, 20, 25]) for (const net of [100, 2_400, 5_000, 12_000, 33_333]) expect(toOrgPrice(net, pct)).toBe(orgTxShownCents({ kind: "charge", amount_cents: net }, null, pct));
  });
  it("barra: 1.000 € → la bolsa de premios ocupa 62,50 € (50 € para los creadores), quedan 937,50 €; con los 750 € libres usados, 100 %", async () => {
    const { campaignBar } = await import("@/lib/economics");
    expect(campaignBar(80_000, 5_000, 0, 20)).toEqual({ total: 100_000, prizes: 6_250, prizesNet: 5_000, spent: 0, committed: 0, left: 93_750, free: 93_750, used: 6_250, pct: 6, prizesPct: 6 });
    expect(campaignBar(80_000, 5_000, 75_000, 20)).toMatchObject({ used: 100_000, left: 0, free: 0, pct: 100 });
    // Cualquier importe: 2.500 € → 125 € de premios (156,25 € del presupuesto), quedan 2.343,75 €.
    expect(campaignBar(200_000, 12_500, 0, 20)).toMatchObject({ total: 250_000, prizes: 15_625, prizesNet: 12_500, left: 234_375 });
    expect(campaignBar(null, 0, 0, 20)).toBeNull();
  });
  it("barra de NOSVAMOSDEAQUÍ (auditoría de Joan): quedan 478,75 €, no 485,13 €; «Quedan» solo baja al aprobar", async () => {
    const { campaignBar } = await import("@/lib/economics");
    // 1.000 € al 20 %: 800 € netos, 50 € de premios, 233,67 € gastados (5 vídeos) y 133,33 € comprometidos (3 aceptados).
    const all = campaignBar(80_000, 5_000, 23_367 + 13_333, 20);
    expect(all?.left).toBe(47_875);
    const split = campaignBar(80_000, 5_000, 23_367 + 13_333, 20, 13_333);
    expect(split).toMatchObject({ total: 100_000, prizes: 6_250, spent: 29_209, left: 64_541, committed: 16_666, free: 47_875 });
    // Total = premios + gastado + comprometido + libre, al céntimo.
    expect(split!.prizes + split!.spent + split!.committed + split!.free).toBe(split!.total);
    // Lo comprometido nunca pasa de lo que queda.
    expect(campaignBar(80_000, 5_000, 90_000, 20, 90_000)).toMatchObject({ left: 93_750, free: 0, committed: 93_750 });
  });
  it("las propuestas anteriores conservan lo pactado: sobreprecio del 10 % y sin comisión", async () => {
    const { creatorNetCents } = await import("@/lib/economics");
    expect(creatorNetCents(32_450, 10, null)).toBe(29_500);
  });
});

describe("campaignLeftNet: «Quedan» de los avisos igual que la barra (auditoría post-Joan)", () => {
  it("solo baja con lo aprobado; lo comprometido no", () => {
    // 800 € netos, 50 de premios, 100 aprobados y 100 de un creador aceptado sin vídeo (comprometido).
    const b = { budget_cents: 80000, spent_cents: 10000, unpaid_cents: 0, prize_reserved_cents: 5000, pending_cents: 0, agreed_reserved_cents: 10000 };
    expect(campaignLeftNet(b)).toBe(65000);
    // A un 20 %: 812,50 €, lo mismo que «Quedan» en campaignBar.
    expect(toOrgGross(campaignLeftNet(b), 20)).toBe(campaignBar(80000, 5000, 20000, 20, 10000)?.left);
    expect(campaignLeftNet({ budget_cents: null, spent_cents: 0 })).toBeNull();
    expect(campaignLeftNet({ budget_cents: 1000, spent_cents: 5000 })).toBe(0);
  });
});

describe("redondeo simétrico y reparto al céntimo (auditoría Codex DIN-02/03)", () => {
  it("un cargo y su anulación suman cero", () => {
    expect(toOrgGross(1250, 20)).toBe(1563);
    expect(toOrgGross(-1250, 20)).toBe(-1563);
    expect(orgTxShownCents({ kind: "charge", amount_cents: -1250 }, null, 20)! + orgTxShownCents({ kind: "charge", amount_cents: 1250, reversal_of: "x" }, "charge", 20)!).toBe(0);
    expect(fromOrgGross(-1563, 20)).toBe(-fromOrgGross(1563, 20));
  });
  it("los puestos de premios suman la bolsa en bruto", () => {
    const parts = toOrgGrossParts([6250, 3750, 2500], 20);
    expect(parts.reduce((a, b) => a + b, 0)).toBe(toOrgGross(12500, 20));
    expect(parts).toEqual([7813, 4687, 3125]);
    expect(toOrgGrossParts([5000, 3000, 2000], 0)).toEqual([5000, 3000, 2000]);
  });
});

describe("campaignSpentShownCents (pregunta 3: redondeo por cargo)", () => {
  it("suma cada cargo ya en bruto, como Saldo", () => {
    const txs = [{ budget_used_cents: 3333 }, { budget_used_cents: 3333 }, { budget_used_cents: 3333 }];
    expect(campaignSpentShownCents(txs, 20)).toBe(3 * toOrgGross(3333, 20));
    expect(campaignSpentShownCents(txs, 20)).toBe(12498);
  });
  it("las anulaciones restan y los movimientos sin bolsa no cuentan", () => {
    expect(campaignSpentShownCents([{ budget_used_cents: 10000 }, { budget_used_cents: -10000 }, { budget_used_cents: null }], 20)).toBe(0);
  });
});
