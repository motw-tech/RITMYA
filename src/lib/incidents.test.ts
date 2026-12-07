import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { INCIDENT_STATUS, incidentStatus, incidentTopic } from "./incidents";
import { allIssues, fiscalSchema } from "./creator/validation";

describe("incidencias del creador (C14)", () => {
  it("tema sin el prefijo del panel", () => {
    expect(incidentTopic("panel: Cobro o factura")).toBe("Cobro o factura");
    expect(incidentTopic("panel:")).toBe("Incidencia");
    expect(incidentTopic("creador")).toBe("creador");
  });
  it("estado conocido o abierta", () => {
    expect(incidentStatus("answered")).toBe("answered");
    expect(incidentStatus("closed")).toBe("closed");
    expect(incidentStatus("otra")).toBe("open");
    expect(incidentStatus(null)).toBe("open");
    expect(INCIDENT_STATUS.answered.label).toBe("Respondida");
  });
});

describe("todos los errores a la vez (C12)", () => {
  it("datos de cobro vacíos: un error por campo y un resumen", () => {
    const r = fiscalSchema.safeParse({ fiscal_name: "", tax_id: "", address: "", city: "", postal_code: "", country: "ES", iban: "" });
    expect(r.success).toBe(false);
    const i = allIssues(r.error!);
    expect(Object.keys(i.fieldErrors)).toEqual(expect.arrayContaining(["fiscal_name", "tax_id", "address", "city", "postal_code"]));
    expect(i.field).toBe("fiscal_name");
    expect(i.error).toMatch(/^Hay \d+ datos por corregir/);
  });
  it("un solo error: el mensaje tal cual", () => {
    const r = fiscalSchema.safeParse({ fiscal_name: "Ana Pérez", tax_id: "12345678Z", address: "Calle Mayor 1", city: "Madrid", postal_code: "2800", country: "ES", iban: "ES9121000418450200051332" });
    const i = allIssues(r.error!);
    expect(Object.keys(i.fieldErrors)).toEqual(["postal_code"]);
    expect(i.error).toBe("El código postal español tiene 5 dígitos.");
  });
});
