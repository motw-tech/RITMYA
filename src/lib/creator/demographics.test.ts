import { describe, expect, it } from "vitest";
import { ageApplyError, ageCheck, ageFromBirthDate, birthDateError, genderLabel, missingDemographics } from "./demographics";
import { basicsSchema } from "./validation";

// Mediodía en Madrid del 13/11/2026.
const now = new Date("2026-11-13T11:00:00Z");

describe("ageFromBirthDate", () => {
  it("cuenta los años cumplidos", () => {
    expect(ageFromBirthDate("2000-01-01", now)).toBe(26);
    expect(ageFromBirthDate("2008-11-13", now)).toBe(18); // cumple hoy
    expect(ageFromBirthDate("2008-11-14", now)).toBe(17); // cumple mañana
    expect(ageFromBirthDate("2008-12-01", now)).toBe(17);
  });
  it("usa el día de Madrid, no el UTC", () => {
    // 23:30 UTC del 12/11 = 00:30 del 13/11 en Madrid: ya los ha cumplido.
    expect(ageFromBirthDate("2008-11-13", new Date("2026-11-12T23:30:00Z"))).toBe(18);
  });
  it("falta, inválida o futura → null", () => {
    expect(ageFromBirthDate(null, now)).toBeNull();
    expect(ageFromBirthDate("2001-02-30", now)).toBeNull();
    expect(ageFromBirthDate("hola", now)).toBeNull();
    expect(ageFromBirthDate("2030-01-01", now)).toBeNull();
  });
});

describe("birthDateError (18+ y como mucho 100 años)", () => {
  it("acepta adultos", () => {
    expect(birthDateError("2008-11-13", now)).toBeNull();
    expect(birthDateError("1926-11-14", now)).toBeNull(); // 99
    expect(birthDateError("1926-11-13", now)).toBeNull(); // 100
  });
  it("rechaza menores, fechas absurdas o mal escritas", () => {
    expect(birthDateError("2008-11-14", now)).toMatch(/18 años/);
    expect(birthDateError("2030-01-01", now)).toMatch(/futura/);
    expect(birthDateError("1925-11-13", now)).toMatch(/Revisa/); // 101
    expect(birthDateError("1800-01-01", now)).toMatch(/Revisa/);
    expect(birthDateError("", now)).toMatch(/fecha de nacimiento/);
    expect(birthDateError("13/11/2000", now)).toMatch(/fecha de nacimiento/);
  });
});

describe("basicsSchema", () => {
  const base = { display_name: "Ana", country: "ES", fiscal_kind: "particular", city: " Madrid ", birth_date: "1999-05-20", gender: "mujer" };
  it("pide ciudad, fecha (18+) y género", () => {
    const r = basicsSchema.safeParse(base);
    expect(r.success && r.data.city).toBe("Madrid");
    expect(basicsSchema.safeParse({ ...base, city: "M" }).success).toBe(false);
    expect(basicsSchema.safeParse({ ...base, gender: "x" }).success).toBe(false);
    expect(basicsSchema.safeParse({ ...base, birth_date: "2015-01-01" }).success).toBe(false);
    expect(basicsSchema.safeParse({ ...base, birth_date: undefined }).success).toBe(false);
  });
});

describe("genderLabel y missingDemographics", () => {
  it("etiqueta y faltantes", () => {
    expect(genderLabel("no_dice")).toBe("Prefiero no decirlo");
    expect(genderLabel(null)).toBeNull();
    expect(missingDemographics({ city: "Madrid", birth_date: "2000-01-01", gender: "otro" })).toBe(false);
    expect(missingDemographics({ city: "Madrid", birth_date: null, gender: "otro" })).toBe(true);
  });
});

describe("ageCheck y ageApplyError (C3)", () => {
  it("sin fecha falta; menor de 18, menor; 18 o más, ok", () => {
    expect(ageCheck(null)).toBe("missing");
    expect(ageCheck("")).toBe("missing");
    expect(ageCheck("2015-01-01")).toBe("minor");
    expect(ageCheck("1990-05-05")).toBe("ok");
  });
  it("solo deja apuntarse con 18 años o más", () => {
    expect(ageApplyError("1990-05-05")).toBeNull();
    expect(ageApplyError("2015-01-01")).toMatch(/18 años/);
    expect(ageApplyError(null)).toMatch(/fecha de nacimiento/i);
  });
  it("también para los eventos (C3c)", () => {
    expect(ageApplyError("2015-01-01", new Date(), "eventos")).toBe("Tienes que tener 18 años o más para apuntarte a eventos.");
    expect(ageApplyError(null, new Date(), "eventos")).toMatch(/fecha de nacimiento/i);
    expect(ageApplyError("1990-05-05", new Date(), "eventos")).toBeNull();
  });
});
