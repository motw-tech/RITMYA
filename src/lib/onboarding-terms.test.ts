import { describe, expect, it } from "vitest";
import { termsInOnboarding } from "@/lib/onboarding-terms";
import { postLoginPath } from "@/lib/auth-flow";

describe("termsInOnboarding: términos en el paso 1 del alta en vez de /app/terminos", () => {
  it("creador sin ficha o en el paso 1 sin enviar: en el asistente", () => {
    expect(termsInOnboarding(null)).toBe(true);
    expect(termsInOnboarding({ review_status: "incomplete", onboarding_step: 1 })).toBe(true);
    expect(termsInOnboarding({ review_status: "incomplete", onboarding_step: 0 })).toBe(true);
  });
  it("pasado el paso 1 o con el perfil enviado: /app/terminos como siempre", () => {
    expect(termsInOnboarding({ review_status: "incomplete", onboarding_step: 2 })).toBe(false);
    expect(termsInOnboarding({ review_status: "pending", onboarding_step: 1 })).toBe(false);
    expect(termsInOnboarding({ review_status: "approved", onboarding_step: 4 })).toBe(false);
  });
});

describe("postLoginPath", () => {
  it("/app pasa al panel del rol; cualquier otro destino se respeta", () => {
    expect(postLoginPath("/app", "/app/creador")).toBe("/app/creador");
    expect(postLoginPath("/app", null)).toBe("/app");
    expect(postLoginPath("/app/artista/campanas", "/app/artista")).toBe("/app/artista/campanas");
  });
});
