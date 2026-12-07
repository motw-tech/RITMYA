import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import type { CheckoutInput, CheckoutStart, PaymentEvent, PaymentEventKind, PaymentNotification } from "@/lib/payments/types";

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
      returnUrl: input.returnUrl,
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
  // Sin Basic Auth configurada se confía solo en el HMAC de cada elemento. Con solo una de las dos variables es un error
  // de configuración: se rechaza (y lo avisa la comprobación del sistema) en vez de aceptar sin comprobar nada.
  if (!cfg.webhookUser && !cfg.webhookPassword) return true;
  if (!cfg.webhookUser || !cfg.webhookPassword) return false;
  const expected = Buffer.from(`Basic ${Buffer.from(`${cfg.webhookUser}:${cfg.webhookPassword}`).toString("base64")}`);
  const got = Buffer.from(authorization ?? "");
  return got.length === expected.length && timingSafeEqual(got, expected);
}

/**
 * Eventos de Adyen que mueven dinero ya cobrado (#309). El resto (CAPTURE, REPORT_AVAILABLE…) se ignora. Los que
 * devuelven el dinero a Ritmya (devolución fallida o revertida, contracargo revertido, prearbitraje ganado) son
 * incidencias «a favor», no devoluciones ni contracargos (E9).
 */
const ADYEN_EVENTS: Record<string, PaymentEventKind> = {
  REFUND: "refund",
  CANCEL_OR_REFUND: "refund",
  REFUND_WITH_DATA: "refund",
  REFUND_FAILED: "favorable",
  REFUNDED_REVERSED: "favorable",
  CANCELLATION: "cancellation",
  TECHNICAL_CANCEL: "cancellation",
  CHARGEBACK: "chargeback",
  SECOND_CHARGEBACK: "chargeback",
  NOTIFICATION_OF_CHARGEBACK: "chargeback",
  CHARGEBACK_REVERSED: "favorable",
  PREARBITRATION_WON: "favorable",
  PREARBITRATION_LOST: "chargeback",
  REQUEST_FOR_INFORMATION: "chargeback",
  NOTIFICATION_OF_FRAUD: "chargeback",
};

/**
 * Lee el cuerpo del webhook. Devuelve las notificaciones de pago (AUTHORISATION) con firma válida, los eventos de
 * devolución, cancelación y contracargo (#309) y cuántas llegaron con firma no válida (se descartan).
 * Las devoluciones y cancelaciones rechazadas (success = false) no mueven dinero y no se registran.
 */
export function parseAdyenWebhook(cfg: AdyenConfig, body: unknown): { payments: PaymentNotification[]; events: PaymentEvent[]; invalid: number } {
  const items = ((body as { notificationItems?: { NotificationRequestItem?: AdyenNotificationItem }[] })?.notificationItems ?? [])
    .map((x) => x?.NotificationRequestItem)
    .filter((x): x is AdyenNotificationItem => !!x);
  const payments: PaymentNotification[] = [];
  const events: PaymentEvent[] = [];
  let invalid = 0;
  for (const i of items) {
    if (!verifyAdyenItem(i, cfg.hmacKey) || i.merchantAccountCode !== cfg.merchantAccount) {
      invalid++;
      continue;
    }
    const ok = i.success === "true";
    const amountCents = typeof i.amount?.value === "number" && i.amount.currency === "EUR" ? i.amount.value : null;
    const kind = i.eventCode ? ADYEN_EVENTS[i.eventCode] : undefined;
    if (kind) {
      if (!ok && kind !== "chargeback") continue;
      events.push({
        kind,
        orderRef: i.merchantReference ?? null,
        providerRef: i.pspReference ?? null,
        eventCode: i.eventCode!,
        success: ok,
        amountCents,
        detail: [i.eventCode, i.reason, i.originalReference ? `pago original ${i.originalReference}` : null].filter(Boolean).join(" · "),
        raw: { ...i, additionalData: undefined },
      });
      continue;
    }
    if (i.eventCode !== "AUTHORISATION" || !i.merchantReference) continue;
    payments.push({
      orderRef: i.merchantReference,
      ok,
      amountCents,
      providerRef: i.pspReference ?? null,
      error: ok ? null : i.reason || "Pago rechazado",
      raw: { ...i, additionalData: undefined },
    });
  }
  return { payments, events, invalid };
}
