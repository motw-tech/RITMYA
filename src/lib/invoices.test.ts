import { describe, expect, it } from "vitest";
import { baseFromTotal, computeVat, DEFAULT_INVOICE_BANK, eurosToCents, formatIban, formatInvoiceNumber, issuerMissing, parseInvoiceBank, parseInvoiceIssuer, parseInvoiceNumber, readInvoiceBank, readInvoiceIssuer } from "@/lib/invoices";
import { eurPdf, renderInvoicePdf } from "@/lib/invoice-pdf";

describe("formatInvoiceNumber", () => {
  it("año, -R y al menos dos cifras", () => {
    expect(formatInvoiceNumber(2026, 1)).toBe("2026-R01");
    expect(formatInvoiceNumber(2026, 2)).toBe("2026-R02");
    expect(formatInvoiceNumber(2026, 10)).toBe("2026-R10");
    expect(formatInvoiceNumber(2026, 99)).toBe("2026-R99");
    expect(formatInvoiceNumber(2026, 100)).toBe("2026-R100");
    expect(formatInvoiceNumber(2027, 1)).toBe("2027-R01");
  });
  it("rechaza números y años no válidos", () => {
    expect(() => formatInvoiceNumber(2026, 0)).toThrow();
    expect(() => formatInvoiceNumber(2026, 1.5)).toThrow();
    expect(() => formatInvoiceNumber(26, 1)).toThrow();
  });
  it("parseInvoiceNumber es la inversa y no acepta otras numeraciones", () => {
    expect(parseInvoiceNumber("2026-R07")).toEqual({ year: 2026, n: 7 });
    expect(parseInvoiceNumber("2026-R100")).toEqual({ year: 2026, n: 100 });
    expect(parseInvoiceNumber("2026-R7")).toBeNull();
    expect(parseInvoiceNumber("2026-R007")).toBeNull();
    expect(parseInvoiceNumber("2026-R00")).toBeNull();
    expect(parseInvoiceNumber("2026-014")).toBeNull();
  });
});

describe("computeVat (IVA sobre la base)", () => {
  it("21 % de la base y total = base + IVA", () => {
    expect(computeVat(100000)).toEqual({ base_cents: 100000, vat_pct: 21, vat_cents: 21000, total_cents: 121000 });
    expect(computeVat(12345)).toEqual({ base_cents: 12345, vat_pct: 21, vat_cents: 2592, total_cents: 14937 }); // 25,9245 → 25,92
  });
  it("redondea al céntimo, mitad hacia arriba", () => {
    expect(computeVat(50).vat_cents).toBe(11); // 10,5 → 11
    expect(computeVat(5).vat_cents).toBe(1); // 1,05 → 1
    expect(computeVat(150).vat_cents).toBe(32); // 31,5 → 32
    expect(computeVat(0).total_cents).toBe(0);
  });
  it("otros tipos de IVA", () => {
    expect(computeVat(10000, 10).vat_cents).toBe(1000);
    expect(computeVat(10000, 0).total_cents).toBe(10000);
  });
  it("rechaza bases no enteras o negativas", () => {
    expect(() => computeVat(-1)).toThrow();
    expect(() => computeVat(10.5)).toThrow();
  });
});

describe("eurosToCents", () => {
  it("acepta formato español e inglés", () => {
    expect(eurosToCents("1.000,00")).toBe(100000);
    expect(eurosToCents("1000")).toBe(100000);
    expect(eurosToCents("1234.5")).toBe(123450);
    expect(eurosToCents("0,05 €")).toBe(5);
  });
  it("rechaza lo que no es un importe", () => {
    expect(eurosToCents("")).toBeNull();
    expect(eurosToCents("abc")).toBeNull();
    expect(eurosToCents("1,234")).toBeNull();
    expect(eurosToCents("-5")).toBeNull();
  });
});

describe("emisor", () => {
  it("sin datos del titular: no se puede emitir", () => {
    const i = readInvoiceIssuer(undefined);
    expect(i.legal_name).toBe("");
    expect(issuerMissing(i)).toMatch(/razón social, NIF\/CIF, dirección/);
  });
  it("completo: nada que falte", () => {
    expect(issuerMissing({ legal_name: "Algarete SL", tax_id: "B12345678", address: "Calle Mayor 1, Madrid", email: "" })).toBeNull();
  });
  it("valida el formulario", () => {
    expect(parseInvoiceIssuer({ legal_name: "", tax_id: "x", email: "no" })).toMatchObject({ ok: false, errors: { legal_name: expect.any(String), tax_id: expect.any(String), email: expect.any(String) } });
    expect(parseInvoiceIssuer({ legal_name: "Algarete SL", tax_id: "b 1234 5678", address: "Madrid", email: "hola@algarete.es" })).toEqual({ ok: true, value: { legal_name: "Algarete SL", tax_id: "B12345678", address: "Madrid", email: "hola@algarete.es" } });
  });
});

describe("PDF", () => {
  it("importes con dos decimales y miles", () => {
    expect(eurPdf(121000).replace(/\s/g, " ")).toBe("1.210,00 €");
    expect(eurPdf(5).replace(/\s/g, " ")).toBe("0,05 €");
  });
  it("genera un PDF A4 de una página, también con caracteres que la fuente no tiene", async () => {
    const bytes = await renderInvoicePdf({
      number: "2026-R01",
      issued_at: "2026-11-12",
      concept: "Campaña «Me Encanta» · noviembre 🎵 — 東京",
      ...computeVat(100000),
      issuer: { legal_name: "Algarete", tax_id: "B12345678", address: "Calle Mayor 1\n28013 Madrid", email: "facturas@algarete.es" },
      client: { name: "Sello Ñandú SL", tax_id: "B87654321", address: "Avenida de la Música 7, Barcelona" },
    });
    const head = Buffer.from(bytes.slice(0, 5)).toString("latin1");
    expect(head).toBe("%PDF-");
    const { PDFDocument } = await import("pdf-lib");
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(1);
    const [w, h] = [doc.getPage(0).getWidth(), doc.getPage(0).getHeight()];
    expect(Math.round(w)).toBe(595);
    expect(Math.round(h)).toBe(842);
    expect(doc.getTitle()).toBe("Factura 2026-R01");
  });
});

describe("baseFromTotal (total con IVA incluido)", () => {
  it("un ingreso de 1.000 € con IVA da una factura de 1.000 € justos", () => {
    const base = baseFromTotal(100000);
    expect(base).toBe(82645);
    expect(computeVat(base).total_cents).toBe(100000);
  });
  it("cuadra el total en muchos importes", () => {
    for (const t of [1, 99, 121, 12345, 99999, 560000]) {
      expect(computeVat(baseFromTotal(t)).total_cents).toBeLessThanOrEqual(t);
      expect(t - computeVat(baseFromTotal(t)).total_cents).toBeLessThanOrEqual(1);
    }
  });
});

describe("datos bancarios", () => {
  it("por defecto, la cuenta de Algarete (CaixaBank) con un IBAN válido", async () => {
    const { isValidIban } = await import("@/lib/payments/sepa");
    const b = readInvoiceBank(undefined);
    expect(b.holder).toBe("Algarete Producciones S.L.");
    expect(isValidIban(b.iban)).toBe(true);
    expect(formatIban(b.iban)).toBe("ES67 2100 5529 9402 0005 7847");
  });
  it("valida IBAN, BIC y titular", async () => {
    const { isValidIban } = await import("@/lib/payments/sepa");
    expect(parseInvoiceBank({ holder: "X", bank: "", bank_address: "", iban: "ES00 1111", bic: "12" }, isValidIban)).toMatchObject({ ok: false, errors: { iban: expect.any(String), bic: expect.any(String) } });
    expect(parseInvoiceBank({ holder: "", bank: "", bank_address: "", iban: "", bic: "" }, isValidIban)).toEqual({ ok: true, value: { holder: "", bank: "", bank_address: "", iban: "", bic: "" } });
    expect(parseInvoiceBank({ ...DEFAULT_INVOICE_BANK, iban: "es67 2100 5529 9402 0005 7847" }, isValidIban)).toMatchObject({ ok: true, value: { iban: "ES6721005529940200057847" } });
  });
  it("una factura guardada conserva sus datos bancarios; las antiguas no tienen", () => {
    expect(readInvoiceIssuer({ legal_name: "A", tax_id: "B", address: "C", email: "", bank: DEFAULT_INVOICE_BANK }).bank?.bic).toBe("CAIXESBBXXX");
    expect(readInvoiceIssuer({ legal_name: "A", tax_id: "B", address: "C", email: "" }).bank).toBeUndefined();
  });
});
