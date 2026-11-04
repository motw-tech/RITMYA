import { describe, expect, it } from "vitest";
import { emptyToUndefined, fieldErrors, httpUrl, optionalHttpUrl, optionalInt, optionalNumber, parseDecimal, whatsappNumber, z } from "@/lib/validation";
import { parseCountryShares } from "@/lib/countries";
import { changes } from "@/lib/audit-diff";

describe("preprocesador de campos vacíos (#167)", () => {
  const field = optionalNumber(z.number().int().min(0));
  it('"" no se convierte en 0', () => {
    expect(emptyToUndefined("")).toBeUndefined();
    expect(field.parse("")).toBeUndefined();
    expect(field.parse("   ")).toBeUndefined();
  });
  it('"0" sí es 0 y "12" es 12', () => {
    expect(field.parse("0")).toBe(0);
    expect(field.parse("12")).toBe(12);
  });
  it("entero opcional con límites", () => {
    expect(optionalInt(1, 5).parse("")).toBeUndefined();
    expect(optionalInt(1, 5).safeParse("9").success).toBe(false);
  });
});

describe("cifras con coma decimal (#168)", () => {
  it('"90,50" es 90,5 y nunca 9050', () => {
    expect(parseDecimal("90,50")).toBe(90.5);
    expect(parseDecimal("12.5")).toBe(12.5);
    expect(parseDecimal("90 €")).toBe(90);
  });
  it("lo que no es una cifra no se queda con los dígitos sueltos", () => {
    expect(Number.isNaN(parseDecimal("1.5k"))).toBe(true);
    expect(Number.isNaN(parseDecimal("1.500,00"))).toBe(true);
    expect(optionalNumber(z.number()).safeParse("1.5k").success).toBe(false);
  });
});

describe("enlaces solo http(s) (#262)", () => {
  it("rechaza javascript:, data: y ftp:", () => {
    for (const u of ["javascript:alert(1)", "data:text/html,hola", "ftp://x.com/a"]) expect(httpUrl().safeParse(u).success).toBe(false);
  });
  it("acepta https y vacío en el opcional", () => {
    expect(httpUrl().safeParse("https://viralizamos.es/x").success).toBe(true);
    expect(optionalHttpUrl().safeParse("").success).toBe(true);
  });
  it("WhatsApp solo con dígitos y prefijo", () => {
    expect(whatsappNumber.parse("+34 600 111 222")).toBe("34600111222");
    expect(whatsappNumber.safeParse("llámame").success).toBe(false);
    expect(whatsappNumber.parse("")).toBe("");
  });
});

describe("errores en español y por campo (#267)", () => {
  it("mensajes en español", () => {
    const r = z.object({ email: z.string().email(), web: z.string().url() }).safeParse({ email: "a@", web: "x" });
    expect(r.success).toBe(false);
    const e = fieldErrors(r.error!);
    expect(e.email).toMatch(/email/i);
    expect(e.web).toMatch(/enlace/i);
    expect(Object.values(e).join(" ")).not.toMatch(/Invalid/);
  });
  it("filas: la ruta incluye el índice", () => {
    const r = z.object({ faq: z.array(z.object({ q: z.string().min(1) })) }).safeParse({ faq: [{ q: "ok" }, { q: "" }] });
    expect(Object.keys(fieldErrors(r.error!))).toContain("faq.1.q");
  });
});

describe("países de las estadísticas (#164)", () => {
  it("entiende códigos, nombres y separadores", () => {
    const r = parseCountryShares("ES 62, México 12; AR:8");
    expect(r).toEqual({ ok: true, shares: { ES: 62, MX: 12, AR: 8 } });
  });
  it("dice qué país no entiende en vez de descartarlo", () => {
    const r = parseCountryShares("ES 60, XX 10, Ñu 5");
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.errors.join(" ")).toMatch(/XX/);
      expect(r.errors.join(" ")).toMatch(/Ñu/);
    }
  });
});

describe("registro: qué cambió (#158)", () => {
  it("solo guarda los campos distintos", () => {
    expect(changes({ a: 1, b: "x" }, { a: 1, b: "y", c: null })).toEqual({ b: { from: "x", to: "y" } });
  });
});
