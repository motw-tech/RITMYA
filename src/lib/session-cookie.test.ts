import { describe, expect, it } from "vitest";
import { subFromAuthCookies } from "@/lib/session-cookie";

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
const token = `${b64({ alg: "HS256" })}.${b64({ sub: "user-1" })}.firma`;
const value = "base64-" + Buffer.from(JSON.stringify({ access_token: token, refresh_token: "r" })).toString("base64url");

describe("subFromAuthCookies (#440)", () => {
  it("cookie entera con prefijo base64-", () => {
    expect(subFromAuthCookies([{ name: "otra", value: "x" }, { name: "sb-abc-auth-token", value }])).toBe("user-1");
  });
  it("cookie en trozos, en cualquier orden", () => {
    const parts = [value.slice(0, 40), value.slice(40, 90), value.slice(90)];
    expect(subFromAuthCookies([
      { name: "sb-abc-auth-token.2", value: parts[2] },
      { name: "sb-abc-auth-token.0", value: parts[0] },
      { name: "sb-abc-auth-token.1", value: parts[1] },
    ])).toBe("user-1");
  });
  it("JSON sin prefijo", () => {
    expect(subFromAuthCookies([{ name: "sb-abc-auth-token", value: JSON.stringify({ access_token: token }) }])).toBe("user-1");
  });
  it("sin cookie o con formato raro, null", () => {
    expect(subFromAuthCookies([])).toBeNull();
    expect(subFromAuthCookies([{ name: "sb-abc-auth-token", value: "base64-@@@" }])).toBeNull();
    expect(subFromAuthCookies([{ name: "sb-abc-auth-token", value: JSON.stringify({ access_token: 3 }) }])).toBeNull();
  });
});
