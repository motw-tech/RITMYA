import { describe, expect, it } from "vitest";
import { cssColorToHex, haptic, hideSplash, nativePushReady, setStatusBar } from "@/lib/native";

// En el navegador (y en los tests) no hay app: todo es no-op y nunca lanza.
describe("native fuera de la app", () => {
  it("vibración, barra de estado y pantalla de arranque no hacen nada", () => {
    expect(() => {
      haptic();
      haptic("success");
      haptic("select");
      setStatusBar("light");
      setStatusBar("dark", { top: "#0c0c0e", bottom: "#ffffff" });
      hideSplash();
    }).not.toThrow();
  });
  it("push: sin el plugin de notificaciones (fuera de la app o sin puente), no está disponible (APP-03)", async () => {
    await expect(nativePushReady()).resolves.toBe(false);
  });
});

describe("cssColorToHex (franjas de las barras del sistema en Android)", () => {
  it("rgb, rgba y color(srgb) a #rrggbb, sin la transparencia", () => {
    expect(cssColorToHex("rgb(255, 255, 255)")).toBe("#ffffff");
    expect(cssColorToHex("rgba(251, 248, 243, 0.9)")).toBe("#fbf8f3");
    expect(cssColorToHex("rgb(12 12 14 / 50%)")).toBe("#0c0c0e");
    expect(cssColorToHex("color(srgb 1 1 1)")).toBe("#ffffff");
    expect(cssColorToHex("color(srgb 0.0471 0.0471 0.0549 / 0.9)")).toBe("#0c0c0e");
  });
  it("transparente o desconocido: null (se usa el color de la pantalla)", () => {
    expect(cssColorToHex("rgba(0, 0, 0, 0)")).toBeNull();
    expect(cssColorToHex("transparent")).toBeNull();
    expect(cssColorToHex("oklab(0.9 0 0)")).toBeNull();
    expect(cssColorToHex("")).toBeNull();
    expect(cssColorToHex(undefined)).toBeNull();
  });
});
