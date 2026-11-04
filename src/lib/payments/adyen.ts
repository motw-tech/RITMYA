import { createHmac, timingSafeEqual } from "node:crypto";
import type { CheckoutInput, CheckoutStart, PaymentNotification } from "@/lib/payments/types";

/**
 * Adyen · Checkout Sessions API en modo «hosted» (página de pago de Adyen, sin JavaScript propio) y webhook
 * estándar con firma HMAC-SHA256 por elemento.
 * Variables: ADYEN_API_KEY, ADYEN_MERCHANT_ACCOUNT, ADYEN_HMAC_KEY (hex), ADYEN_ENV=test|live,
 * ADYEN_LIVE_PREFIX (solo live) y, opcionales, ADYEN_WEBHOOK_USERNAME / ADYEN_WEBHOOK_PASSWORD (Basic Auth).
 */

export interface AdyenConfig {
  apiKey: string;
  merchantAccount: string;
  hmacKey: string;
  env: "test" | "live";
  livePrefix: string | null;
  webhookUser: string | null;
  webhookPassword: string | null;
}

export function adyenConfig(env: Record<string, string | undefined> = process.env): AdyenConfig | null {
  const apiKey = env.ADYEN_API_KEY?.trim();
  const merchantAccount = env.ADYEN_MERCHANT_ACCOUNT?.trim();
  const hmacKey = env.ADYEN_HMAC_KEY?.trim();
  if (!apiKey || !merchantAccount || !hmacKey) return null;
  const live = env.ADYEN_ENV === "live";
  if (live && !env.ADYEN_LIVE_PREFIX?.trim()) return null;
  return {
    apiKey,
    merchantAccount,
    hmacKey,
    env: live ? "live" : "test",
    livePrefix: env.ADYEN_LIVE_PREFIX?.trim() || null,
    webhookUser: env.ADYEN_WEBHOOK_USERNAME?.trim() || null,
    webhookPassword: env.ADYEN_WEBHOOK_PASSWORD?.trim() || null,
  };
}

export function checkoutBaseUrl(cfg: Pick<AdyenConfig, "env" | "livePrefix">): string {
  return cfg.env === "live" ? `https://${cfg.livePrefix}-checkout-live.adyenpayments.com/checkout/v71` : "https://checkout-test.adyen.com/v71";
}

/** Crea una sesión de pago alojada en Adyen y devuelve la URL a la que se redirige al pagador. */
export async function createAdyenSession(cfg: AdyenConfig, input: CheckoutInput, fetchImpl: typeof fetch = fetch): Promise<CheckoutStart> {
  const res = await fetchImpl(`${checkoutBaseUrl(cfg)}/sessions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-API-Key": cfg.apiKey, "Idempotency-Key": input.orderRef },
    body: JSON.stringify({
      merchantAccount: cfg.merchantAccount,
      amount: { currency: "EUR", value: input.amountCents },
      reference: input.orderRef,
      returnUrl: input.okUrl,
      mode: "hosted",
      countryCode: "ES",
      shopperLocale: "es-ES",
      lineItems: [{ quantity: 1, amountIncludingTax: input.amountCents, description: input.description.slice(0, 100) }],
    }),
    signal: AbortSignal.timeout(20_000),
  });
  const body = (await res.json().catch(() => ({}))) as { id?: string; url?: string; message?: string };
  if (!res.ok || !body.url) throw new Error(`Adyen ${res.status}: ${body.message ?? "sin URL de pago"}`);
  return { kind: "redirect", url: body.url, providerRef: body.id };
}

export interface AdyenNotificationItem {
  additionalData?: Record<string, string>;
  amount?: { value?: number; currency?: string };
  eventCode?: string;
  merchantAccountCode?: string;
  merchantReference?: string;
  originalReference?: string;
  pspReference?: string;
  reason?: string;
  success?: string;
}

/** Cadena firmada de un NotificationRequestItem (orden fijo de Adyen; vacíos si faltan). */
export function adyenSigningString(i: AdyenNotificationItem): string {
  return [i.pspReference ?? "", i.originalReference ?? "", i.merchantAccountCode ?? "", i.merchantReference ?? "", String(i.amount?.value ?? ""), i.amount?.currency ?? "", i.eventCode ?? "", i.success ?? ""].join(":");
}

/** HMAC-SHA256 (Base64) con la clave HMAC del webhook (hexadecimal). */
export function adyenHmac(i: AdyenNotificationItem, hexKey: string): string {
  return createHmac("sha256", Buffer.from(hexKey, "hex")).update(adyenSigningString(i), "utf8").digest("base64");
}

export function verifyAdyenItem(i: AdyenNotificationItem, hexKey: string): boolean {
  const got = i.additionalData?.hmacSignature;
  if (!got) return false;
  const a = Buffer.from(adyenHmac(i, hexKey));
  const b = Buffer.from(got);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Comprueba la Basic Auth del webhook si está configurada. */
export function adyenBasicAuthOk(cfg: AdyenConfig, authorization: string | null): boolean {
  if (!cfg.webhookUser || !cfg.webhookPassword) return true;
  const expected = Buffer.from(`Basic ${Buffer.from(`${cfg.webhookUser}:${cfg.webhookPassword}`).toString("base64")}`);
  const got = Buffer.from(authorization ?? "");
  return got.length === expected.length && timingSafeEqual(got, expected);
}

/**
 * Lee el cuerpo del webhook. Devuelve las notificaciones de pago (AUTHORISATION) con firma válida y cuántas
 * llegaron con firma no válida (se descartan).
 */
export function parseAdyenWebhook(cfg: AdyenConfig, body: unknown): { payments: PaymentNotification[]; invalid: number } {
  const items = ((body as { notificationItems?: { NotificationRequestItem?: AdyenNotificationItem }[] })?.notificationItems ?? [])
    .map((x) => x?.NotificationRequestItem)
    .filter((x): x is AdyenNotificationItem => !!x);
  const payments: PaymentNotification[] = [];
  let invalid = 0;
  for (const i of items) {
    if (!verifyAdyenItem(i, cfg.hmacKey) || i.merchantAccountCode !== cfg.merchantAccount) {
      invalid++;
      continue;
    }
    if (i.eventCode !== "AUTHORISATION" || !i.merchantReference) continue;
    const ok = i.success === "true";
    payments.push({
      orderRef: i.merchantReference,
      ok,
      amountCents: typeof i.amount?.value === "number" && i.amount.currency === "EUR" ? i.amount.value : null,
      providerRef: i.pspReference ?? null,
      error: ok ? null : i.reason || "Pago rechazado",
      raw: { ...i, additionalData: undefined },
    });
  }
  return { payments, invalid };
}
