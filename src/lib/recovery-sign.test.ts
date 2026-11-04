import { describe, expect, it } from "vitest";
import { isRecoverySession, readRecoveryWith, signRecoveryWith } from "./recovery-sign";

const jwt = (claims: object) => `x.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.y`;
const USER = "11111111-1111-4111-8111-111111111111";

describe("isRecoverySession", () => {
  it("acepta el redirectType de supabase-js", () => {
    expect(isRecoverySession("recovery", null)).toBe(true);
  });
  it("acepta el método recovery en el amr del token", () => {
    expect(isRecoverySession(null, jwt({ amr: [{ method: "recovery", timestamp: 1 }] }))).toBe(true);
  });
  it("rechaza sesiones normales (contraseña, OAuth) y tokens rotos", () => {
    expect(isRecoverySession(null, jwt({ amr: [{ method: "password" }] }))).toBe(false);
    expect(isRecoverySession(null, jwt({ amr: [{ method: "oauth" }] }))).toBe(false);
    expect(isRecoverySession(null, "basura")).toBe(false);
    expect(isRecoverySession(undefined, undefined)).toBe(false);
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
