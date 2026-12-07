import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
import { paymentCheck } from "@/lib/health-checks";
import { adyenBasicAuthOk, adyenConfig } from "@/lib/payments/adyen";

const REDSYS = { PAYMENT_PROVIDER: "redsys", REDSYS_MERCHANT_CODE: "999008881", REDSYS_TERMINAL: "1", REDSYS_SECRET_KEY: "sq7HjrUOBfKmC576ILgskD5srU870gJ7" };
const ADYEN = { PAYMENT_PROVIDER: "adyen", ADYEN_API_KEY: "k", ADYEN_MERCHANT_ACCOUNT: "m", ADYEN_HMAC_KEY: "00" };

describe("comprobación de la pasarela", () => {
  it("Redsys en pruebas dentro de producción es un error", () => {
    expect(paymentCheck({ ...REDSYS, VERCEL_ENV: "production" }).ok).toBe(false);
    expect(paymentCheck({ ...REDSYS, VERCEL_ENV: "production", REDSYS_ENV: "production" }).ok).toBe(true);
    expect(paymentCheck({ ...REDSYS, VERCEL_ENV: "preview" }).ok).toBe(true);
  });
  it("Adyen en pruebas dentro de producción es un error", () => {
    expect(paymentCheck({ ...ADYEN, VERCEL_ENV: "production" }).ok).toBe(false);
    expect(paymentCheck({ ...ADYEN }).ok).toBe(true);
  });
  it("Adyen con solo usuario o solo contraseña del webhook es un error", () => {
    expect(paymentCheck({ ...ADYEN, ADYEN_WEBHOOK_USERNAME: "u" }).ok).toBe(false);
    expect(paymentCheck({ ...ADYEN, ADYEN_WEBHOOK_USERNAME: "u", ADYEN_WEBHOOK_PASSWORD: "p" }).ok).toBe(true);
  });
});

describe("Basic Auth del webhook de Adyen", () => {
  const basic = (u: string, p: string) => `Basic ${Buffer.from(`${u}:${p}`).toString("base64")}`;
  it("sin usuario ni contraseña: solo HMAC", () => {
    expect(adyenBasicAuthOk(adyenConfig(ADYEN)!, null)).toBe(true);
  });
  it("con las dos: exige la cabecera correcta", () => {
    const cfg = adyenConfig({ ...ADYEN, ADYEN_WEBHOOK_USERNAME: "u", ADYEN_WEBHOOK_PASSWORD: "p" })!;
    expect(adyenBasicAuthOk(cfg, basic("u", "p"))).toBe(true);
    expect(adyenBasicAuthOk(cfg, basic("u", "x"))).toBe(false);
    expect(adyenBasicAuthOk(cfg, null)).toBe(false);
  });
  it("con solo una de las dos: se rechaza", () => {
    expect(adyenBasicAuthOk(adyenConfig({ ...ADYEN, ADYEN_WEBHOOK_USERNAME: "u" })!, basic("u", ""))).toBe(false);
  });
});
