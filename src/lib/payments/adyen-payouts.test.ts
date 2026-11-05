import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

describe("adyenTransferKey (frente B, B1)", () => {
  it("el primer intento usa el id del cobro (compatibilidad) y cada intento nuevo su propia clave", async () => {
    const { adyenTransferKey } = await import("@/lib/payments/adyen-payouts");
    expect(adyenTransferKey("p1", 0)).toBe("p1");
    expect(adyenTransferKey("p1", null)).toBe("p1");
    expect(adyenTransferKey("p1", 1)).toBe("p1:1");
    expect(adyenTransferKey("p1", 2)).not.toBe(adyenTransferKey("p1", 1));
  });
  it("la clave del intento va como Idempotency-Key y como referencia", async () => {
    const { startAdyenPayout, adyenTransferKey } = await import("@/lib/payments/adyen-payouts");
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ id: "TR-9", status: "received" }), { status: 200 }));
    const key = adyenTransferKey("2f0c7c3e-0000-4000-a000-000000000001", 3);
    await startAdyenPayout({ apiKey: "k", balanceAccountId: "BA", env: "test" }, { amountCents: 1000, iban: "ES9121000418450200051332", holderName: "X", reference: key, description: "d" }, fetchImpl as unknown as typeof fetch);
    const [, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect((init.headers as Record<string, string>)["Idempotency-Key"]).toBe(key);
    expect(JSON.parse(String(init.body)).reference).toBe(key);
  });
});
