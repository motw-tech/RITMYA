import { describe, expect, it } from "vitest";
import { addDaysYmd, formatDateTimeEs, madridDayEndIso, madridDayStartIso, madridOffsetMinutes, madridYmd } from "@/lib/dates";

/** Límites de día en hora de Madrid para filtros y exportaciones (#322, #323). */
describe("días en hora de Madrid", () => {
  it("desfase real de invierno y de verano", () => {
    expect(madridOffsetMinutes(new Date("2026-01-15T12:00:00Z"))).toBe(60);
    expect(madridOffsetMinutes(new Date("2026-07-15T12:00:00Z"))).toBe(120);
  });

  it("el día empieza a las 00:00 de Madrid (CET y CEST)", () => {
    expect(madridDayStartIso("2026-01-15")).toBe("2026-01-14T23:00:00.000Z");
    expect(madridDayStartIso("2026-07-01")).toBe("2026-06-30T22:00:00.000Z");
    expect(madridDayEndIso("2026-06-30")).toBe("2026-06-30T22:00:00.000Z");
    expect(madridDayEndIso("2026-12-31")).toBe("2026-12-31T23:00:00.000Z");
  });

  it("días del cambio de hora", () => {
    // 29/03/2026: a las 02:00 pasan a ser las 03:00; el día empieza aún en invierno.
    expect(madridDayStartIso("2026-03-29")).toBe("2026-03-28T23:00:00.000Z");
    expect(madridDayStartIso("2026-03-30")).toBe("2026-03-29T22:00:00.000Z");
    // 25/10/2026: el día empieza en verano y termina en invierno.
    expect(madridDayStartIso("2026-10-25")).toBe("2026-10-24T22:00:00.000Z");
    expect(madridDayEndIso("2026-10-25")).toBe("2026-10-25T23:00:00.000Z");
  });

  it("un movimiento del 1 de julio a las 00:30 de Madrid cae en julio, no en junio", () => {
    const at = "2026-06-30T22:30:00.000Z"; // 01/07/2026 00:30 en Madrid
    const inRange = (from: string, to: string) => at >= madridDayStartIso(from) && at < madridDayEndIso(to);
    expect(inRange("2026-07-01", "2026-07-31")).toBe(true);
    expect(inRange("2026-06-01", "2026-06-30")).toBe(false);
    expect(madridYmd(at)).toBe("2026-07-01");
  });

  it("la hora se enseña en hora de Madrid", () => {
    expect(formatDateTimeEs("2026-07-01T08:00:00Z")).toContain("10:00");
  });
});

describe("addDaysYmd", () => {
  it("suma días cruzando meses y años", () => {
    expect(addDaysYmd("2026-12-21", 14)).toBe("2027-01-04");
    expect(addDaysYmd("2026-02-25", 7)).toBe("2026-03-04");
    expect(addDaysYmd("2026-11-24", 0)).toBe("2026-11-24");
  });
});
