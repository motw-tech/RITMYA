import { describe, expect, it, vi } from "vitest";
import { createPublicKey, generateKeyPairSync, verify } from "node:crypto";

vi.mock("server-only", () => ({}));
const { apnsConfig, apnsJwt, apnsPayload, classifyApnsResponse } = await import("@/lib/push/apns");

describe("apnsConfig", () => {
  it("sin clave o sin Key ID no hay configuración (no se manda nada)", () => {
    expect(apnsConfig({})).toBeNull();
    expect(apnsConfig({ APNS_PRIVATE_KEY: "x" })).toBeNull();
    expect(apnsConfig({ APNS_KEY_ID: "ABC" })).toBeNull();
  });
  it("valores de Ritmya por defecto y saltos de línea escritos como \\n", () => {
    expect(apnsConfig({ APNS_PRIVATE_KEY: "-----BEGIN\\nabc\\n-----END", APNS_KEY_ID: "K1" })).toEqual({
      teamId: "XLY28WMXMM",
      keyId: "K1",
      bundleId: "com.majotek.ritmya",
      privateKey: "-----BEGIN\nabc\n-----END",
    });
    expect(apnsConfig({ APNS_PRIVATE_KEY: "x", APNS_KEY_ID: "K1", APPLE_TEAM_ID: "T2" })?.teamId).toBe("T2");
    expect(apnsConfig({ APNS_PRIVATE_KEY: "x", APNS_KEY_ID: "K1", APPLE_TEAM_ID: "T2", APNS_TEAM_ID: "T3" })?.teamId).toBe("T3");
  });
});

describe("apnsJwt", () => {
  it("JWT ES256 con kid e iss, firma verificable con la clave pública", () => {
    const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
    const pem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
    const jwt = apnsJwt({ teamId: "TEAM", keyId: "KEY", bundleId: "b", privateKey: pem }, 1_700_000_000);
    const [h, p, s] = jwt.split(".");
    expect(JSON.parse(Buffer.from(h, "base64url").toString())).toEqual({ alg: "ES256", kid: "KEY" });
    expect(JSON.parse(Buffer.from(p, "base64url").toString())).toEqual({ iss: "TEAM", iat: 1_700_000_000 });
    const ok = verify("sha256", Buffer.from(`${h}.${p}`), { key: createPublicKey(publicKey), dsaEncoding: "ieee-p1363" }, Buffer.from(s, "base64url"));
    expect(ok).toBe(true);
  });
});

describe("apnsPayload", () => {
  it("título, texto y ruta del panel", () => {
    expect(JSON.parse(apnsPayload({ title: "Nueva propuesta", body: "Entra en «Verano»", href: "/app/creador/campanas" }))).toEqual({
      aps: { alert: { title: "Nueva propuesta", body: "Entra en «Verano»" }, sound: "default" },
      href: "/app/creador/campanas",
    });
  });
  it("sin texto ni ruta, y nunca una URL de fuera", () => {
    expect(JSON.parse(apnsPayload({ title: "Hola", body: "  ", href: "https://malo.example" }))).toEqual({ aps: { alert: { title: "Hola" }, sound: "default" } });
    expect(JSON.parse(apnsPayload({ title: "Hola", href: "//malo.example/x" })).href).toBeUndefined();
  });
  it("recorta textos largos (APNs admite 4 KB)", () => {
    const p = JSON.parse(apnsPayload({ title: "t".repeat(500), body: "b".repeat(5000) }));
    expect(p.aps.alert.title).toHaveLength(120);
    expect(p.aps.alert.body).toHaveLength(400);
    expect(p.aps.alert.body.endsWith("…")).toBe(true);
  });
});

describe("classifyApnsResponse", () => {
  it("200 enviado; 410 o Unregistered: el token ya no vale", () => {
    expect(classifyApnsResponse(200, undefined)).toEqual({ ok: true });
    expect(classifyApnsResponse(410, "Unregistered")).toMatchObject({ ok: false, gone: true });
    expect(classifyApnsResponse(400, "ExpiredToken")).toMatchObject({ ok: false, gone: true });
  });
  it("BadDeviceToken: el token es del otro entorno (Xcode ↔ App Store)", () => {
    expect(classifyApnsResponse(400, "BadDeviceToken")).toMatchObject({ ok: false, wrongEnvironment: true });
  });
  it("otros fallos (clave, límite…) no borran el token", () => {
    const r = classifyApnsResponse(403, "InvalidProviderToken");
    expect(r).toEqual({ ok: false, reason: "InvalidProviderToken" });
    expect(classifyApnsResponse(500, undefined)).toEqual({ ok: false, reason: "HTTP 500" });
  });
});
