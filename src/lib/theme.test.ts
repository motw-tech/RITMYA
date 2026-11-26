import { describe, expect, it } from "vitest";
import { contrast, derivedBrand, themeCss } from "@/lib/theme";

describe("texto sobre el color principal (auditoría 25/11/2026)", () => {
  const base = { background: "#fbf8f3", surface: "#ffffff" };
  it("con el naranja de marca, texto oscuro (el blanco no llega a 4,5:1)", () => {
    const d = derivedBrand({ ...base, brand: "#ff5a36" });
    expect(d.on_brand).toBe("#160804");
    expect(contrast(d.on_brand, "#ff5a36")).toBeGreaterThanOrEqual(4.5);
  });
  it("con un color principal oscuro, texto blanco", () => {
    expect(derivedBrand({ ...base, brand: "#1d3557" }).on_brand).toBe("#ffffff");
  });
  it("el CSS del tema lleva --on-brand", () => {
    expect(themeCss({ ...base, brand: "#ff5a36" } as Parameters<typeof themeCss>[0])).toContain("--on-brand:#160804");
  });
});
