import { describe, expect, it } from "vitest";
import { isRecoverySession, readRecoveryWith, signRecoveryWith } from "./recovery-sign";

const USER = "11111111-1111-4111-8111-111111111111";

describe("isRecoverySession", () => {
  it("acepta el redirectType de supabase-js", () => {
    expect(isRecoverySession("recovery")).toBe(true);
  });
  it("rechaza sesiones normales (enlace mágico, alta, OAuth)", () => {
    expect(isRecoverySession("magiclink")).toBe(false);
    expect(isRecoverySession("signup")).toBe(false);
    expect(isRecoverySession(null)).toBe(false);
    expect(isRecoverySession(undefined)).toBe(false);
  });
});

describe("marca de recuperación", () => {
  it("vale para su cuenta y caduca", () => {
    const now = Date.now();
    const v = signRecoveryWith("s", USER, now);
    expect(readRecoveryWith("s", v, USER, now)).toBe(true);
    expect(readRecoveryWith("otro", v, USER, now)).toBe(false);
    expect(readRecoveryWith("s", v, "22222222-2222-4222-8222-222222222222", now)).toBe(false);
    expect(readRecoveryWith("s", v, USER, now + 31 * 60 * 1000)).toBe(false);
  });
});
