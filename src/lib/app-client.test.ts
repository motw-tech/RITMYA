import { describe, expect, it, vi } from "vitest";
import { appBuild, appPlatform, downloadSupport, needsAppUpdate, providersForClient, pushEnabled, pushTarget, supportsPush, usesAuthSession } from "@/lib/app-client";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/referrals", () => ({ REF_RE: /^[a-z0-9]{6,12}$/i }));
const { appCallbackTarget } = await import("@/lib/app-callback");
const { GET } = await import("@/app/(auth)/auth/app-callback/route");

const SAFARI = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148";
const ANDROID = "Mozilla/5.0 (Linux; Android 15; Pixel 9 Build/AP3A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36";
const ALL = ["google", "apple", "discord", "facebook"] as const;

describe("appBuild", () => {
  it("navegador: null", () => expect(appBuild(SAFARI)).toBeNull());
  it("build 1 sin versión", () => expect(appBuild(`${SAFARI} RitmyaApp`)).toBe(1));
  it("build con versión", () => {
    expect(appBuild(`${SAFARI} RitmyaApp/2`)).toBe(2);
    expect(appBuild(`${SAFARI} RitmyaApp/3`)).toBe(3);
    expect(appBuild(`${SAFARI} RitmyaApp/12`)).toBe(12);
  });
});

describe("providersForClient", () => {
  it("navegador: todos, en su orden", () => expect(providersForClient(null, ALL)).toEqual([...ALL]));
  it("build 1: ninguno", () => expect(providersForClient(1, ALL)).toEqual([]));
  it("build 2: solo Apple", () => expect(providersForClient(2, ALL)).toEqual(["apple"]));
  it("build 3+: Apple, Google y Discord (los configurados, en su orden)", () => {
    expect(providersForClient(3, ALL)).toEqual(["google", "apple", "discord"]);
    expect(providersForClient(4, ["discord", "twitch"])).toEqual(["discord"]);
  });
});

describe("usesAuthSession", () => {
  it("solo Google y Discord desde la build 3", () => {
    expect(usesAuthSession(3, "google")).toBe(true);
    expect(usesAuthSession(3, "discord")).toBe(true);
    expect(usesAuthSession(3, "apple")).toBe(false);
    expect(usesAuthSession(7, "apple", "ios")).toBe(false);
    expect(usesAuthSession(6, "apple", "android")).toBe(false);
    expect(usesAuthSession(7, "apple", "android")).toBe(true);
    expect(usesAuthSession(2, "google")).toBe(false);
    expect(usesAuthSession(null, "google")).toBe(false);
  });
});

describe("appCallbackTarget", () => {
  const target = (q: string) => new URL(appCallbackTarget(new URLSearchParams(q)));

  it("reenvía code, next, ref y sb_flow_id a ritmya://auth/callback", () => {
    const u = target("code=abc-123_X&next=%2Fapp%2Fcreador&ref=abc123&sb_flow_id=f1&p=apple&otro=1");
    expect(u.protocol).toBe("ritmya:");
    expect(u.host).toBe("auth");
    expect(u.pathname).toBe("/callback");
    expect(Object.fromEntries(u.searchParams)).toEqual({ code: "abc-123_X", next: "/app/creador", ref: "abc123", sb_flow_id: "f1" });
  });

  it("valida next, ref y code", () => {
    const u = target("code=a%20b%3Cscript&next=https%3A%2F%2Fevil.com&ref=x");
    expect(Object.fromEntries(u.searchParams)).toEqual({ next: "/app" });
  });

  it("reenvía los errores del proveedor", () => {
    const u = target("error=access_denied&error_code=bad.code&error_description=Cancelado%20por%20el%20usuario");
    expect(u.searchParams.get("error")).toBe("access_denied");
    expect(u.searchParams.get("error_code")).toBe("bad.code");
    expect(u.searchParams.get("error_description")).toBe("Cancelado por el usuario");
  });

  it("sin error no reenvía error_description", () => {
    expect(target("error_description=hola").searchParams.has("error_description")).toBe(false);
  });

  it("la ruta redirige (302) a ritmya://", async () => {
    const res = GET(new Request("https://www.ritmya.com/auth/app-callback?code=abc&next=%2Fapp") as never);
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("ritmya://auth/callback?code=abc&next=%2Fapp");
  });
});

describe("notificaciones push (build 4+)", () => {
  it("solo en la app desde la build 4", () => {
    expect(supportsPush(null)).toBe(false);
    expect(supportsPush(3)).toBe(false);
    expect(supportsPush(appBuild(`${SAFARI} RitmyaApp/4`))).toBe(true);
  });
  it("al tocarla, solo abre rutas del propio sitio", () => {
    expect(pushTarget({ href: "/app/artista/avisos" })).toBe("/app/artista/avisos");
    expect(pushTarget({ href: "https://malo.example" })).toBeNull();
    expect(pushTarget({ href: "//malo.example" })).toBeNull();
    expect(pushTarget({ href: 5 })).toBeNull();
    expect(pushTarget(undefined)).toBeNull();
  });
});

describe("Android (build 5+)", () => {
  it("el sistema sale del user agent; en el navegador, null", () => {
    expect(appPlatform(SAFARI)).toBeNull();
    expect(appPlatform(ANDROID)).toBeNull();
    expect(appPlatform(`${SAFARI} RitmyaApp/5`)).toBe("ios");
    expect(appPlatform(`${ANDROID} RitmyaApp/5`)).toBe("android");
  });
  it("mismo número de build; Apple solo desde la build con Custom Tab", () => {
    expect(appBuild(`${ANDROID} RitmyaApp/5`)).toBe(5);
    expect(providersForClient(5, ALL, "android")).toEqual(["google", "discord"]);
    expect(providersForClient(6, ALL, "android")).toEqual(["google", "discord"]);
    expect(providersForClient(7, ALL, "android")).toEqual(["google", "apple", "discord"]);
    expect(providersForClient(6, ALL, "ios")).toEqual(["google", "apple", "discord"]);
  });
  it("descargas: todas en el navegador y desde la build 7; antes, sin CSV, y en Android sin archivos", () => {
    expect(downloadSupport(null, null)).toEqual({ csv: true, files: true });
    expect(downloadSupport(6, "ios")).toEqual({ csv: false, files: true });
    expect(downloadSupport(6, "android")).toEqual({ csv: false, files: false });
    expect(downloadSupport(7, "android")).toEqual({ csv: true, files: true });
  });
  it("push: solo en la app (build 4+)", () => {
    expect(pushEnabled(ANDROID)).toBe(false);
    expect(pushEnabled(`${ANDROID} RitmyaApp/5`)).toBe(true);
    expect(pushEnabled(`${SAFARI} RitmyaApp/3`)).toBe(false);
  });
});

describe("needsAppUpdate", () => {
  it("sin mínima, nunca; en el navegador, nunca", () => {
    expect(needsAppUpdate(5, null)).toBe(false);
    expect(needsAppUpdate(null, 9)).toBe(false);
  });
  it("solo por debajo de la mínima", () => {
    expect(needsAppUpdate(6, 7)).toBe(true);
    expect(needsAppUpdate(7, 7)).toBe(false);
  });
});
