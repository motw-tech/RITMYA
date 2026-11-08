import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { adyenHmac, type AdyenNotificationItem } from "@/lib/payments/adyen";
import { encodeParams, signParams } from "@/lib/payments/redsys";

// Rutas de notificación de las pasarelas con notificaciones firmadas de ejemplo (#314). La base de datos se
// simula: se comprueba qué se manda a completePayment / recordPaymentEvent y qué responde la ruta.
const completePayment = vi.fn();
const recordPaymentEvent = vi.fn();
vi.mock("server-only", () => ({}));
vi.mock("@/lib/payments/complete", () => ({ completePayment: (...a: unknown[]) => completePayment(...a), recordPaymentEvent: (...a: unknown[]) => recordPaymentEvent(...a) }));
vi.mock("@/lib/db", () => ({ reportError: vi.fn() }));

const HMAC = "44782DEF547AAA06C910C43932B1EB0C71FC68D9D0C057550C48EC2ACF6BA056";
const REDSYS_KEY = "sq7HjrUOBfKmC576ILgskD5srU870gJ7";

beforeEach(() => {
  completePayment.mockReset().mockResolvedValue({ ok: true, retry: false, status: "paid" });
  recordPaymentEvent.mockReset().mockResolvedValue({ ok: true, retry: false });
  vi.stubEnv("ADYEN_API_KEY", "k");
  vi.stubEnv("ADYEN_MERCHANT_ACCOUNT", "TestMerchant");
  vi.stubEnv("ADYEN_HMAC_KEY", HMAC);
  vi.stubEnv("ADYEN_WEBHOOK_USERNAME", "");
  vi.stubEnv("ADYEN_WEBHOOK_PASSWORD", "");
  vi.stubEnv("REDSYS_MERCHANT_CODE", "999008881");
  vi.stubEnv("REDSYS_SECRET_KEY", REDSYS_KEY);
  vi.stubEnv("REDSYS_TERMINAL", "1");
});

describe("/api/pagos/adyen", () => {
  const item: AdyenNotificationItem = { pspReference: "P1", merchantAccountCode: "TestMerchant", merchantReference: "2611ABCD1234", amount: { value: 50000, currency: "EUR" }, eventCode: "AUTHORISATION", success: "true" };
  const signed = (i: AdyenNotificationItem) => ({ NotificationRequestItem: { ...i, additionalData: { hmacSignature: adyenHmac(i, HMAC) } } });
  const post = async (items: unknown[]) => {
    const { POST } = await import("@/app/api/pagos/adyen/route");
    return POST(new NextRequest("http://localhost/api/pagos/adyen", { method: "POST", body: JSON.stringify({ live: "false", notificationItems: items }), headers: { "content-type": "application/json" } }));
  };

  it("pago firmado → completePayment y «[accepted]»", async () => {
    const res = await post([signed(item)]);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("[accepted]");
    expect(completePayment).toHaveBeenCalledWith("adyen", expect.objectContaining({ orderRef: "2611ABCD1234", ok: true, amountCents: 50000 }));
  });
  it("firma falsa → no se aplica nada y no se da por entregado (Adyen reintenta)", async () => {
    const res = await post([{ NotificationRequestItem: { ...item, additionalData: { hmacSignature: "falsa" } } }]);
    expect(res.status).toBe(401);
    expect(completePayment).not.toHaveBeenCalled();
  });
  it("una firma falsa junto a elementos válidos: se aplican los válidos y se acepta", async () => {
    const res = await post([{ NotificationRequestItem: { ...item, additionalData: { hmacSignature: "falsa" } } }, signed(item)]);
    expect(res.status).toBe(200);
    expect(completePayment).toHaveBeenCalledTimes(1);
  });
  it("contracargo → incidencia, no pago (#309)", async () => {
    await post([signed({ ...item, pspReference: "C1", eventCode: "CHARGEBACK" })]);
    expect(completePayment).not.toHaveBeenCalled();
    expect(recordPaymentEvent).toHaveBeenCalledWith("adyen", expect.objectContaining({ kind: "chargeback", orderRef: "2611ABCD1234" }));
  });
  it("error transitorio → 500 para que Adyen reintente", async () => {
    completePayment.mockResolvedValue({ ok: false, retry: true });
    expect((await post([signed(item)])).status).toBe(500);
  });
  it("sin configuración → 404", async () => {
    vi.stubEnv("ADYEN_HMAC_KEY", "");
    expect((await post([signed(item)])).status).toBe(404);
  });
});

describe("/api/pagos/redsys", () => {
  const form = (o: Record<string, string>) => {
    const mp = encodeParams(o);
    const f = new URLSearchParams({ Ds_SignatureVersion: "HMAC_SHA256_V1", Ds_MerchantParameters: mp, Ds_Signature: signParams(mp, o.Ds_Order, REDSYS_KEY) });
    return f.toString();
  };
  const post = async (body: string) => {
    const { POST } = await import("@/app/api/pagos/redsys/route");
    return POST(new NextRequest("http://localhost/api/pagos/redsys", { method: "POST", body, headers: { "content-type": "application/x-www-form-urlencoded" } }));
  };

  it("pago autorizado → completePayment y OK", async () => {
    const res = await post(form({ Ds_Order: "2611ABCD1234", Ds_Amount: "50000", Ds_Response: "0000", Ds_MerchantCode: "999008881" }));
    expect(res.status).toBe(200);
    expect(completePayment).toHaveBeenCalledWith("redsys", expect.objectContaining({ orderRef: "2611ABCD1234", ok: true, amountCents: 50000 }));
  });
  it("devolución → incidencia (#309)", async () => {
    await post(form({ Ds_Order: "2611ABCD1234", Ds_Amount: "50000", Ds_Response: "0900", Ds_TransactionType: "3" }));
    expect(completePayment).not.toHaveBeenCalled();
    expect(recordPaymentEvent).toHaveBeenCalledWith("redsys", expect.objectContaining({ kind: "refund", success: true }));
  });
  it("firma manipulada → 400", async () => {
    const res = await post(form({ Ds_Order: "2611ABCD1234", Ds_Amount: "50000", Ds_Response: "0000" }).replace(/Ds_Signature=[^&]*/, "Ds_Signature=AAAA"));
    expect(res.status).toBe(400);
    expect(completePayment).not.toHaveBeenCalled();
  });
});
