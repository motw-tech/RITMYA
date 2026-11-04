import { describe, expect, it } from "vitest";
import { buildPain001, formatIban, isValidIban, sepaDebtorFromEnv, sepaText } from "@/lib/payments/sepa";

describe("IBAN", () => {
  it("valida los dígitos de control", () => {
    expect(isValidIban("ES91 2100 0418 4502 0005 1332")).toBe(true);
    expect(isValidIban("es9121000418450200051332")).toBe(true);
    expect(isValidIban("DE89370400440532013000")).toBe(true);
    expect(isValidIban("ES9121000418450200051333")).toBe(false);
    expect(isValidIban("ES91")).toBe(false);
    expect(isValidIban(null)).toBe(false);
  });
  it("formato para mostrar", () => {
    expect(formatIban("es9121000418450200051332")).toBe("ES91 2100 0418 4502 0005 1332");
  });
});

describe("texto SEPA", () => {
  it("quita acentos y caracteres no admitidos", () => {
    expect(sepaText("Begoña Ruíz & Cía. <S.L.>", 70)).toBe("Begona Ruiz Cia. S.L.");
    expect(sepaText("x".repeat(100), 70)).toHaveLength(70);
  });
});

describe("pain.001.001.03", () => {
  const debtor = { name: "Viralizamos SL", iban: "ES7921000813610123456789", bic: "CAIXESBBXXX", initiatingPartyId: "B12345678000" };
  const transfers = [
    { endToEndId: "VZ-aaaa", amountCents: 18450, creditorName: "Lucía Pérez", creditorIban: "ES91 2100 0418 4502 0005 1332", remittance: "Viralizamos · cobro factura 2026-01" },
    { endToEndId: "VZ-bbbb", amountCents: 9000, creditorName: "Mario & Co", creditorIban: "DE89370400440532013000", remittance: "Viralizamos · cobro" },
  ];

  it("genera el XML con totales, cuentas y fecha", () => {
    const xml = buildPain001({ messageId: "VZ20261104120000", createdAt: new Date("2026-11-04T12:00:00.000Z"), executionDate: "2026-11-05", debtor, transfers });
    expect(xml).toContain('xmlns="urn:iso:std:iso:20022:tech:xsd:pain.001.001.03"');
    expect(xml).toContain("<MsgId>VZ20261104120000</MsgId>");
    expect(xml).toContain("<CreDtTm>2026-11-04T12:00:00</CreDtTm>");
    expect(xml.match(/<NbOfTxs>2<\/NbOfTxs>/g)).toHaveLength(2);
    expect(xml.match(/<CtrlSum>274.50<\/CtrlSum>/g)).toHaveLength(2);
    expect(xml).toContain("<ReqdExctnDt>2026-11-05</ReqdExctnDt>");
    expect(xml).toContain("<IBAN>ES7921000813610123456789</IBAN>");
    expect(xml).toContain("<BIC>CAIXESBBXXX</BIC>");
    expect(xml).toContain('<InstdAmt Ccy="EUR">184.50</InstdAmt>');
    expect(xml).toContain("<Nm>Lucia Perez</Nm>");
    expect(xml).toContain("<IBAN>ES9121000418450200051332</IBAN>");
    expect(xml).toContain("<Nm>Mario Co</Nm>");
    expect(xml).toContain("<Id>B12345678000</Id>");
    expect(xml).not.toMatch(/[áéíóúñ&]/);
  });
  it("rechaza IBAN o importes no válidos", () => {
    expect(() => buildPain001({ messageId: "X", createdAt: new Date(), executionDate: "2026-11-05", debtor, transfers: [{ ...transfers[0], creditorIban: "ES0000" }] })).toThrow(/IBAN de Lucía Pérez/);
    expect(() => buildPain001({ messageId: "X", createdAt: new Date(), executionDate: "2026-11-05", debtor, transfers: [{ ...transfers[0], amountCents: 0 }] })).toThrow(/Importe/);
    expect(() => buildPain001({ messageId: "X", createdAt: new Date(), executionDate: "2026-11-05", debtor: { ...debtor, iban: "ES00" }, transfers })).toThrow(/SEPA_DEBTOR_IBAN/);
    expect(() => buildPain001({ messageId: "X", createdAt: new Date(), executionDate: "2026-11-05", debtor, transfers: [] })).toThrow();
  });
  it("cuenta ordenante desde el entorno", () => {
    expect(sepaDebtorFromEnv({})).toBeNull();
    expect(sepaDebtorFromEnv({ SEPA_DEBTOR_NAME: "Viralizamos SL", SEPA_DEBTOR_IBAN: "es79 2100 0813 6101 2345 6789" })).toEqual({ name: "Viralizamos SL", iban: "ES7921000813610123456789", bic: null, initiatingPartyId: null });
  });
});
