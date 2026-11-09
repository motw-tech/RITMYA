import { generateKeyPairSync, verify } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const reportError = vi.fn();
vi.mock("@/lib/db", () => ({ reportError: (...a: unknown[]) => reportError(...a) }));

// Cliente admin falso: una fila de apple_tokens en memoria.
let row: { id: string; refresh_token: string | null; access_token: string | null; revoke_attempts?: number } | null = null;
const deleted: string[] = [];
const upserts: unknown[] = [];
const updates: Record<string, unknown>[] = [];
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: row, error: null }) }) }),
      delete: () => ({ eq: async (_c: string, id: string) => (deleted.push(id), { error: null }) }),
      update: (r: Record<string, unknown>) => ({ eq: async () => (updates.push(r), { error: null }) }),
      upsert: async (r: unknown) => (upserts.push(r), { error: null }),
    }),
  }),
}));

const { appleClientSecret, appleConfig, revokeAppleTokens, saveAppleTokens, APPLE_REVOKE_URL } = await import("./apple-auth");

const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
const pem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
const cfg = { teamId: "TEAM123456", keyId: "KEY1234567", clientId: "com.majotek.ritmya.web", privateKey: pem };

beforeEach(() => {
  row = null;
  deleted.length = 0;
  upserts.length = 0;
  updates.length = 0;
  reportError.mockClear();
});

describe("appleConfig", () => {
  it("sin clave no hay configuración", () => {
    expect(appleConfig({})).toBeNull();
  });
  it("acepta la clave con los saltos de línea escritos como \\n y usa los IDs de Ritmya por defecto", () => {
    const c = appleConfig({ APPLE_PRIVATE_KEY: pem.replace(/\n/g, "\\n") });
    expect(c?.privateKey).toBe(pem);
    expect(c).toMatchObject({ teamId: "XLY28WMXMM", keyId: "PAYT6N6WPZ", clientId: "com.majotek.ritmya.web" });
  });
});

describe("appleClientSecret", () => {
  it("es un JWT ES256 válido para Apple, firmado con la clave", () => {
    const jwt = appleClientSecret(cfg, 1_800_000_000);
    const [h, p, s] = jwt.split(".");
    expect(JSON.parse(Buffer.from(h, "base64url").toString())).toEqual({ alg: "ES256", kid: "KEY1234567", typ: "JWT" });
    expect(JSON.parse(Buffer.from(p, "base64url").toString())).toEqual({ iss: "TEAM123456", iat: 1_800_000_000, exp: 1_800_000_300, aud: "https://appleid.apple.com", sub: "com.majotek.ritmya.web" });
    expect(verify("sha256", Buffer.from(`${h}.${p}`), { key: publicKey, dsaEncoding: "ieee-p1363" }, Buffer.from(s, "base64url"))).toBe(true);
  });
});

describe("saveAppleTokens", () => {
  it("no guarda nada si no llega ningún token", async () => {
    await saveAppleTokens("u1", { refresh: null, access: "" });
    expect(upserts).toEqual([]);
  });
  it("sin refresh token no pisa el que ya había", async () => {
    await saveAppleTokens("u1", { access: "acc" });
    expect(upserts[0]).not.toHaveProperty("refresh_token");
  });
});

describe("revokeAppleTokens", () => {
  it("sin tokens guardados no llama a Apple", async () => {
    const f = vi.fn();
    expect(await revokeAppleTokens("u1", { fetch: f, config: cfg })).toBe("none");
    expect(f).not.toHaveBeenCalled();
  });
  it("revoca el refresh token y borra la fila", async () => {
    row = { id: "t1", refresh_token: "ref", access_token: "acc" };
    const f = vi.fn(async () => new Response("", { status: 200 }));
    expect(await revokeAppleTokens("u1", { fetch: f as unknown as typeof fetch, config: cfg })).toBe("revoked");
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(APPLE_REVOKE_URL);
    const body = new URLSearchParams(String(init.body));
    expect(body.get("token")).toBe("ref");
    expect(body.get("token_type_hint")).toBe("refresh_token");
    expect(body.get("client_id")).toBe("com.majotek.ritmya.web");
    expect(deleted).toEqual(["t1"]);
  });
  it("si Apple falla, lo registra, deja la fila pendiente de reintento y no lanza", async () => {
    row = { id: "t2", refresh_token: null, access_token: "acc" };
    const f = vi.fn(async () => new Response("invalid_client", { status: 400 }));
    expect(await revokeAppleTokens("u1", { fetch: f as unknown as typeof fetch, config: cfg })).toBe("failed");
    expect(deleted).toEqual([]);
    expect(reportError).toHaveBeenCalled();
    expect(updates[0]).toMatchObject({ revoke_attempts: 1 });
    expect(updates[0]).toHaveProperty("revoke_pending_at");
  });
  it("sin la clave .p8 configurada avisa y no llama a Apple", async () => {
    row = { id: "t3", refresh_token: "ref", access_token: null };
    const f = vi.fn();
    expect(await revokeAppleTokens("u1", { fetch: f, config: null })).toBe("no-config");
    expect(f).not.toHaveBeenCalled();
    expect(updates[0]).toHaveProperty("revoke_pending_at");
  });
});
