import { describe, expect, it } from "vitest";
import { DEFAULT_SERVICE_PRICES } from "@/lib/campaign-services";
import { addDays, proposalTotalText, listDiscountPct, VAT_PCT, freeSlug, proposalSlug, proposalToken, PROPOSAL_TOKEN_RE, slugify, budgetLine, computeProposal, draftFromSaved, draftLines, type ProposalDraft, discountCents, proposalStatus, readGeneralDiscount, readLines, ritmyaMarginCents, serviceLine, todayMadrid, type ProposalLine } from "@/lib/proposals";

const prices = { ...DEFAULT_SERVICE_PRICES, all_fee: 150, trend_fee: 100, review_fee: 100 };

describe("discountCents", () => {
  it("en %: redondea al céntimo", () => {
    expect(discountCents(100_000, { kind: "pct", value: 10 })).toBe(10_000);
    expect(discountCents(999, { kind: "pct", value: 33.33 })).toBe(333);
  });
  it("en €: nunca más que el importe ni negativo", () => {
    expect(discountCents(5_000, { kind: "eur", value: 2_000 })).toBe(2_000);
    expect(discountCents(5_000, { kind: "eur", value: 9_000 })).toBe(5_000);
    expect(discountCents(5_000, { kind: "eur", value: -10 })).toBe(0);
    expect(discountCents(5_000, { kind: "pct", value: 150 })).toBe(5_000);
  });
  it("sin descuento o importe 0: 0", () => {
    expect(discountCents(5_000, null)).toBe(0);
    expect(discountCents(0, { kind: "pct", value: 10 })).toBe(0);
  });
});

describe("computeProposal", () => {
  it("presupuesto de 1.000 € + pack completo: 1.150 €, 50 € de premios y 740.741–1.250.000 views", () => {
    const t = computeProposal([budgetLine(100_000), serviceLine(prices, "all")], null, 5);
    expect(t.total_cents).toBe(115_000);
    expect(t.budget_cents).toBe(100_000);
    expect(t.prizes_cents).toBe(5_000);
    expect(t.views).toEqual({ min: 740_741, max: 1_250_000 });
  });
  it("descuentos por línea y sobre el total", () => {
    const lines: ProposalLine[] = [
      budgetLine(200_000, { kind: "pct", value: 5 }), // 2.000 − 100
      serviceLine(prices, "trend", { kind: "eur", value: 5_000 }), // 100 − 50
      { kind: "custom", label: "Reels extra", unit_cents: 2_500, qty: 4, discount: null }, // 100
    ];
    const t = computeProposal(lines, { kind: "eur", value: 10_000 }, 5);
    expect(t.lines.map((l) => l.total_cents)).toEqual([190_000, 5_000, 10_000]);
    expect(t.gross_cents).toBe(220_000);
    expect(t.line_discounts_cents).toBe(15_000);
    expect(t.subtotal_cents).toBe(205_000);
    expect(t.discount_cents).toBe(10_000);
    expect(t.total_cents).toBe(195_000);
  });
  it("el descuento del presupuesto no cambia views ni premios (la campaña conserva su presupuesto)", () => {
    const t = computeProposal([budgetLine(100_000, { kind: "pct", value: 20 })], null, 5);
    expect(t.total_cents).toBe(80_000);
    expect(t.prizes_cents).toBe(5_000);
    expect(t.views?.min).toBe(740_741);
  });
  it("sin presupuesto: sin views ni premios", () => {
    const t = computeProposal([serviceLine(prices, "profiles")], { kind: "pct", value: 100 }, 5);
    expect(t.total_cents).toBe(0);
    expect(t.views).toBeNull();
    expect(t.prizes_cents).toBe(0);
  });
});

describe("ritmyaMarginCents", () => {
  it("1.000 € al 20 %: quedan 200 € (+ servicios)", () => {
    const t = computeProposal([budgetLine(100_000), serviceLine(prices, "all")], null, 5);
    expect(ritmyaMarginCents(t, 20)).toBe(35_000);
  });
  it("negativo si el descuento supera nuestro servicio", () => {
    const t = computeProposal([budgetLine(100_000, { kind: "pct", value: 30 })], null, 5);
    expect(ritmyaMarginCents(t, 20)).toBe(-10_000);
  });
});

describe("serviceLine", () => {
  it("precios de Parámetros: pack, trend y perfiles (review_fee)", () => {
    expect(serviceLine(prices, "all").unit_cents).toBe(15_000);
    expect(serviceLine(prices, "trend").unit_cents).toBe(10_000);
    expect(serviceLine({ ...prices, review_fee: 120 }, "profiles").unit_cents).toBe(12_000);
    expect(serviceLine(prices, "all").label).toBe("Pack completo");
  });
});

describe("proposalStatus", () => {
  it("caducada si pasó la validez sin aceptar; aceptada aunque haya pasado", () => {
    expect(proposalStatus({ status: "sent", valid_until: "2026-11-09" }, "2026-11-10")).toBe("expired");
    expect(proposalStatus({ status: "draft", valid_until: "2026-11-10" }, "2026-11-10")).toBe("draft");
    expect(proposalStatus({ status: "sent", valid_until: "2026-12-01" }, "2026-11-10")).toBe("sent");
    expect(proposalStatus({ status: "accepted", valid_until: "2026-01-01" }, "2026-11-10")).toBe("accepted");
  });
});

describe("fechas", () => {
  it("hoy en Madrid y sumar días", () => {
    expect(todayMadrid(new Date("2026-11-10T23:30:00Z"))).toBe("2026-11-11");
    expect(addDays("2026-11-10", 30)).toBe("2026-12-10");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  });
});

describe("readLines", () => {
  it("lee lo guardado y descarta lo que no entiende", () => {
    const lines = readLines([
      { kind: "budget", label: "Presupuesto de campaña", unit_cents: 100_000, qty: 1, discount: { kind: "pct", value: 10 } },
      { kind: "service", service: "trend", label: "Creamos el trend", unit_cents: 10_000, qty: 1, discount: { kind: "eur", value: 0 } },
      { kind: "otro", label: "x" },
      "basura",
    ]);
    expect(lines).toHaveLength(2);
    expect(lines[0].discount).toEqual({ kind: "pct", value: 10 });
    expect(lines[1].discount).toBeNull();
    expect(lines[1].service).toBe("trend");
    expect(readLines(null)).toEqual([]);
  });
  it("descuento general de las columnas", () => {
    expect(readGeneralDiscount({ discount_kind: "eur", discount_value: 5000 })).toEqual({ kind: "eur", value: 5000 });
    expect(readGeneralDiscount({ discount_kind: null, discount_value: null })).toBeNull();
  });
});

describe("formulario", () => {
  const draft: ProposalDraft = {
    budget_eur: 1500,
    budget_discount: { kind: "pct", value: 10 },
    service: "all",
    service_discount: { kind: "eur", value: 50 },
    extras: [{ label: "  Sesión de estrategia ", unit_eur: 80.5, qty: 2, discount: null }, { label: "", unit_eur: 10, qty: 1, discount: null }],
    discount: { kind: "eur", value: 0 },
  };
  it("pasa euros a céntimos, quita líneas vacías y descuentos a 0", () => {
    const lines = draftLines(draft, prices);
    expect(lines.map((l) => [l.kind, l.unit_cents, l.qty])).toEqual([["budget", 150_000, 1], ["service", 15_000, 1], ["custom", 8_050, 2]]);
    expect(lines[0].discount).toEqual({ kind: "pct", value: 10 });
    expect(lines[1].discount).toEqual({ kind: "eur", value: 5_000 });
    expect(lines[2].label).toBe("Sesión de estrategia");
    expect(computeProposal(lines, null, 5).total_cents).toBe(135_000 + 10_000 + 16_100);
  });
  it("vuelve al formulario desde lo guardado", () => {
    const back = draftFromSaved(draftLines(draft, prices), { kind: "eur", value: 2_500 });
    expect(back.budget_eur).toBe(1500);
    expect(back.service).toBe("all");
    expect(back.service_discount).toEqual({ kind: "eur", value: 50 });
    expect(back.extras).toHaveLength(1);
    expect(back.discount).toEqual({ kind: "eur", value: 25 });
  });
});

describe("enlace", () => {
  it("nombre legible sin acentos ni símbolos", () => {
    expect(slugify("Sello Demo, S.L.")).toBe("sello-demo-s-l");
    expect(slugify("  Álvaro Núñez & Cía  ")).toBe("alvaro-nunez-cia");
    expect(slugify("¡¡!!")).toBe("");
    expect(slugify("a".repeat(60)).length).toBe(40);
  });
  it("solo el nombre: nombre y apellido juntos, «propuesta» si no queda nada", () => {
    expect(proposalSlug("alo")).toBe("alo");
    expect(proposalSlug("Laura Gómez")).toBe("laura-gomez");
    expect(proposalSlug("!!!")).toBe("propuesta");
  });
  it("si el nombre ya está cogido: -2, -3…", () => {
    expect(freeSlug("alo", [])).toBe("alo");
    expect(freeSlug("alo", ["alo"])).toBe("alo-2");
    expect(freeSlug("alo", ["alo", "alo-2", "alo-4"])).toBe("alo-3");
  });
  it("forma del enlace", () => {
    expect(PROPOSAL_TOKEN_RE.test("alo")).toBe(true);
    expect(PROPOSAL_TOKEN_RE.test("alo-2")).toBe(true);
    expect(PROPOSAL_TOKEN_RE.test("3dbf6b0aa1b5b6adc18e5e33b54ee02154cf")).toBe(true);
    expect(PROPOSAL_TOKEN_RE.test("Alo")).toBe(false);
    expect(PROPOSAL_TOKEN_RE.test("-alo")).toBe(false);
    expect(PROPOSAL_TOKEN_RE.test("sello--demo-abcdefgh")).toBe(false);
    expect(PROPOSAL_TOKEN_RE.test("../etc-abcdefgh")).toBe(false);
  });
});

describe("IVA", () => {
  it("21 % sobre el total ya con descuentos", () => {
    expect(VAT_PCT).toBe(21);
    const t = computeProposal([budgetLine(100_000), serviceLine(prices, "all")], { kind: "eur", value: 5_000 }, 5);
    expect(t.total_cents).toBe(110_000);
    expect(t.vat_cents).toBe(23_100);
    expect(t.total_with_vat_cents).toBe(133_100);
  });
  it("texto del total para los correos", () => {
    expect(proposalTotalText(115_000).replace(/\u00a0/g, " ")).toBe("1.150 € + IVA (1.391,50 € con IVA)");
  });
  it("redondea al céntimo", () => {
    const t = computeProposal([{ kind: "custom", label: "x", unit_cents: 8_050, qty: 1, discount: null }], null, 5);
    expect(t.vat_cents).toBe(1_691);
    expect(t.total_with_vat_cents).toBe(9_741);
  });
});

describe("pack completo frente a los servicios por separado", () => {
  it("150 € frente a 100 + 100 €: 25 % de descuento y 50 € de ahorro", () => {
    const pack = serviceLine(prices, "all");
    expect(pack.list_cents).toBe(20_000);
    expect(listDiscountPct(pack)).toBe(25);
    const t = computeProposal([budgetLine(100_000), pack], null, 5);
    expect(t.lines[1].list_saving_cents).toBe(5_000);
    expect(t.savings_cents).toBe(5_000);
    expect(t.total_cents).toBe(115_000);
  });
  it("suma el ahorro del pack al de los descuentos", () => {
    const t = computeProposal([serviceLine(prices, "all", { kind: "pct", value: 10 })], null, 5);
    expect(t.total_cents).toBe(13_500);
    expect(t.savings_cents).toBe(6_500);
  });
  it("sin ahorro si el pack no es más barato o no es el pack", () => {
    expect(serviceLine({ ...prices, all_fee: 250 }, "all").list_cents).toBeUndefined();
    expect(serviceLine(prices, "trend").list_cents).toBeUndefined();
    expect(listDiscountPct(serviceLine(prices, "trend"))).toBeNull();
  });
  it("se guarda y se lee con la línea", () => {
    expect(readLines([serviceLine(prices, "all")])[0].list_cents).toBe(20_000);
  });
});

describe("premios de la propuesta (tope de 150 €)", () => {
  it("5 % hasta 150 €", () => {
    expect(computeProposal([budgetLine(200_000)], null, 5).prizes_cents).toBe(10_000);
    expect(computeProposal([budgetLine(1_000_000)], null, 5).prizes_cents).toBe(15_000);
  });
  it("con otro tope", () => {
    expect(computeProposal([budgetLine(1_000_000)], null, 5, 20_000).prizes_cents).toBe(20_000);
  });
});

describe("proposalToken (auditoría 14/11/2026)", () => {
  it("añade 10 caracteres aleatorios con al menos una cifra y cumple el formato del enlace", () => {
    for (let i = 0; i < 200; i++) {
      const t = proposalToken("sello-recordings");
      expect(t).toMatch(/^sello-recordings-[a-z0-9]{10}$/);
      expect(t.slice(-10)).toMatch(/[0-9]/);
      expect(PROPOSAL_TOKEN_RE.test(t)).toBe(true);
    }
  });
});
