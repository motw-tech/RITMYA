import { describe, expect, it } from "vitest";
import { haptic, hideSplash, nativePushReady, setStatusBar } from "@/lib/native";

// En el navegador (y en los tests) no hay app: todo es no-op y nunca lanza.
describe("native fuera de la app", () => {
  it("vibración, barra de estado y pantalla de arranque no hacen nada", () => {
    expect(() => {
      haptic();
      haptic("success");
      haptic("select");
      setStatusBar("light");
      hideSplash();
    }).not.toThrow();
  });
  it("push: sin el plugin propio de Android, se da por disponible (iOS)", async () => {
    await expect(nativePushReady()).resolves.toBe(true);
  });
});
