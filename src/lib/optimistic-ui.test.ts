import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * App4 de la comparación con el PDF y el audio de Joan (auditoría post-Joan, 06/12/2026): Participar, las propuestas,
 * aprobar vídeos y pedir el cobro se ven hechos al momento con `useOptimistic`, puesto dentro de la transición antes de
 * esperar al servidor (si no, React avisa y no lo pinta). No hay entorno DOM en vitest: se comprueba en el código.
 */
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

describe("UI optimista (App4)", () => {
  it("Participar: la propuesta se ve enviada antes de la respuesta", () => {
    const src = read("app/app/creador/(panel)/campanas/ApplyButton.tsx");
    expect(src).toMatch(/useOptimistic<number \| null>\(null\)/);
    expect(src).toMatch(/start\(async \(\) => \{\s*setSentCents\(Math\.round\(price \* 100\)\);\s*const r = await applyToCampaign/);
  });

  it("Propuestas y vídeos del artista: la decisión se pinta dentro de la transición", () => {
    const src = read("app/app/artista/campanas/[id]/Review.tsx");
    expect(src).toMatch(/start\(async \(\) => \{\s*optimistic\?\.\(\);\s*const r = await fn\(\);/);
    for (const d of ["accepted", "countered", "rejected"]) expect(src).toContain(`() => setOptimistic("${d}")`);
    expect(src).toContain("() => setOptimistic(st)");
  });

  it("Pedir cobro: se ve solicitado al momento", () => {
    const src = read("app/app/creador/(panel)/dinero/MoneyForms.tsx");
    expect(src).toMatch(/start\(async \(\) => \{\s*setRequested\(true\);\s*const r = await requestPayout/);
  });
});
