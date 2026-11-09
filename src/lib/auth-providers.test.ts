import { describe, expect, it } from "vitest";
import { visibleProviders, type OAuthProvider } from "./auth-providers";

const on = (...p: OAuthProvider[]) => new Set<OAuthProvider>(p);

describe("visibleProviders", () => {
  it("sin poder comprobar Supabase, enseña los elegidos tal cual", () => {
    expect(visibleProviders(["google", "discord"], null)).toEqual(["google", "discord"]);
  });
  it("quita los que Supabase no tiene activados", () => {
    expect(visibleProviders(["google", "discord"], on("google"))).toEqual(["google"]);
  });
  it("con Google y Apple activado, Apple sale el primero aunque no esté elegido (App Store)", () => {
    expect(visibleProviders(["google", "discord"], on("google", "discord", "apple"))).toEqual(["apple", "google", "discord"]);
  });
  it("Apple elegido en otra posición pasa delante sin repetirse", () => {
    expect(visibleProviders(["google", "apple"], on("google", "apple"))).toEqual(["apple", "google"]);
  });
  it("sin otros proveedores visibles no añade Apple", () => {
    expect(visibleProviders(["google"], on("apple"))).toEqual([]);
  });
});
