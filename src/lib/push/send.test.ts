import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const deleted: string[][] = [];
const devices = Array.from({ length: 120 }, (_, i) => ({ token: `tok-${i}-${"x".repeat(150)}`, environment: null, platform: "android" }));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => ({
      select: () => ({ in: async () => ({ data: devices, error: null }) }),
      delete: () => ({
        in: async (_col: string, tokens: string[]) => {
          deleted.push(tokens);
          return { error: null };
        },
      }),
      update: () => ({ eq: async () => ({ error: null }) }),
    }),
  }),
}));
vi.mock("@/lib/db", () => ({ reportError: vi.fn() }));
vi.mock("@/lib/push/apns", () => ({ apnsConfig: () => null, sendToTokens: vi.fn() }));
vi.mock("@/lib/push/fcm", () => ({
  fcmConfig: () => ({ projectId: "p", clientEmail: "e", privateKey: "k" }),
  sendToFcmTokens: async (_cfg: unknown, tokens: string[]) => tokens.map(() => ({ ok: false, gone: true, reason: "UNREGISTERED" })),
}));

const { chunks, GONE_BATCH, pushToUsers } = await import("@/lib/push/send");

describe("chunks", () => {
  it("trocea en orden y sin perder nada", () => {
    expect(chunks([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(chunks([], 50)).toEqual([]);
  });
});

describe("pushToUsers: tokens que ya no valen (L-A2)", () => {
  it("se borran por lotes, no en una sola consulta enorme", async () => {
    const r = await pushToUsers(["u1"], { title: "Hola" });
    expect(r.removed).toBe(120);
    expect(deleted.map((b) => b.length)).toEqual([GONE_BATCH, GONE_BATCH, 20]);
    expect(deleted.flat()).toEqual(devices.map((d) => d.token));
  });
});
