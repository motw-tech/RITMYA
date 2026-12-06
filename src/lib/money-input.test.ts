import { describe, expect, it } from "vitest";
import { eurAmountSchema, eurToCents, formatEurInput, parseEurInput, wholeEurInput } from "./money-input";

describe("parseEurInput (C10: precios con decimales)", () => {
  it.each([
    ["12", 12],
    ["12,5", 12.5],
    ["12,50", 12.5],
    ["12.5", 12.5],
    ["12.75", 12.75],
    ["12 €", 12],
    ["€12,75", 12.75],
    ["12,75€", 12.75],
    [" 12,75 € ", 12.75],
    ["12 euros", 12],
    ["1.250", 1250],
    ["1.250,50", 1250.5],
    ["1,250.50", 1250.5],
    ["1.000.000", 1000000],
    ["1,000,000", 1000000],
    ["1 250", 1250],
    ["0,5", 0.5],
    [",5", 0.5],
    ["+15", 15],
    ["12,", 12],
    ["12.", 12],
  ])("«%s» → %s", (raw, want) => {
    expect(parseEurInput(raw)).toBe(want);
  });

  it("el caso de Joan: «12.75» nunca es 1.275 €", () => {
    expect(parseEurInput("12.75")).toBe(12.75);
    expect(eurToCents(parseEurInput("12.75")!)).toBe(1275);
  });

  it.each(["", " ", "abc", "-5", "12,345", "12.3.4", "1,2,3", "12,5,0", "1.25.0", "12..5", "€", "1.2345", "12,50.1"])("«%s» no se entiende", (raw) => {
    expect(parseEurInput(raw)).toBeNull();
  });

  it("acepta números y descarta los que no son válidos", () => {
    expect(parseEurInput(12.345)).toBe(12.35);
    expect(parseEurInput(Number.NaN)).toBeNull();
    expect(parseEurInput(-1)).toBeNull();
    expect(parseEurInput(null)).toBeNull();
  });
});

describe("eurToCents y formatEurInput", () => {
  it("sin errores de coma flotante", () => {
    expect(eurToCents(12.35)).toBe(1235);
    expect(eurToCents(0.1 + 0.2)).toBe(30);
  });
  it("vuelve a pintar el campo a la española", () => {
    expect(formatEurInput(12)).toBe("12");
    expect(formatEurInput(12.5)).toBe("12,50");
    expect(formatEurInput(12.75)).toBe("12,75");
    expect(formatEurInput(null)).toBe("");
    expect(formatEurInput(Number.NaN)).toBe("");
  });
  it("ida y vuelta", () => {
    for (const v of [1, 9.99, 12.5, 1250.4]) expect(parseEurInput(formatEurInput(v))).toBe(v);
  });
});

describe("eurAmountSchema", () => {
  const s = eurAmountSchema({ min: 1, max: 100, required: "Indica el precio." });
  it("acepta hasta dos decimales dentro de los límites", () => {
    expect(s.safeParse(12.75).success).toBe(true);
    expect(s.safeParse(1).success).toBe(true);
    expect(s.safeParse(100).success).toBe(true);
  });
  it("rechaza más decimales, fuera de rango o vacío", () => {
    expect(s.safeParse(12.755).error?.issues[0]?.message).toMatch(/dos decimales/);
    expect(s.safeParse(0.5).success).toBe(false);
    expect(s.safeParse(100.01).success).toBe(false);
    expect(s.safeParse(undefined).error?.issues[0]?.message).toBe("Indica el precio.");
    expect(s.safeParse(Number.NaN).success).toBe(false);
  });
});

describe("wholeEurInput (ampliar o bajar presupuesto, auditoría post-Joan)", () => {
  it("euros enteros pasan; con céntimos o ilegible no se redondea en silencio", () => {
    expect(wholeEurInput("")).toEqual({ cents: 0, problem: null });
    expect(wholeEurInput("250")).toEqual({ cents: 25000, problem: null });
    expect(wholeEurInput("1.250 €")).toEqual({ cents: 125000, problem: null });
    expect(wholeEurInput("100,50")).toEqual({ cents: 0, problem: "En euros enteros, sin céntimos." });
    expect(wholeEurInput("abc").cents).toBe(0);
    expect(wholeEurInput("abc").problem).toMatch(/por ejemplo 250/);
  });
});
