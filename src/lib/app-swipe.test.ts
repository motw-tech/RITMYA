import { describe, expect, it } from "vitest";
import { swipeAxis, swipeOffset, swipeResult } from "./app-swipe";

describe("deslizar entre apartados (audio de Joan, 10/12/2026)", () => {
  it("no decide hasta que el dedo se mueve un poco", () => {
    expect(swipeAxis(4, 3)).toBeNull();
  });

  it("horizontal solo si lo es claramente; un scroll torcido sigue siendo scroll", () => {
    expect(swipeAxis(-40, 8)).toBe("x");
    expect(swipeAxis(30, 28)).toBe("y");
    expect(swipeAxis(2, 40)).toBe("y");
  });

  it("el contenido sigue al dedo y se resiste en los extremos", () => {
    expect(swipeOffset(-90, 0, 3)).toBe(-90);
    expect(swipeOffset(90, 0, 3)).toBe(30);
    expect(swipeOffset(-90, 2, 3)).toBe(-30);
  });

  it("cambia al arrastrar más de un cuarto del ancho", () => {
    expect(swipeResult({ dx: -120, dt: 600, width: 400, index: 0, count: 3 })).toBe(1);
    expect(swipeResult({ dx: 120, dt: 600, width: 400, index: 1, count: 3 })).toBe(-1);
    expect(swipeResult({ dx: -80, dt: 600, width: 400, index: 0, count: 3 })).toBe(0);
  });

  it("un gesto rápido y corto también cambia", () => {
    expect(swipeResult({ dx: -50, dt: 100, width: 400, index: 0, count: 3 })).toBe(1);
    expect(swipeResult({ dx: -20, dt: 20, width: 400, index: 0, count: 3 })).toBe(0);
  });

  it("no sale del primer ni del último apartado", () => {
    expect(swipeResult({ dx: 300, dt: 100, width: 400, index: 0, count: 3 })).toBe(0);
    expect(swipeResult({ dx: -300, dt: 100, width: 400, index: 2, count: 3 })).toBe(0);
  });
});
