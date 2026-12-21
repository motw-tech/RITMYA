import "server-only";
import { createCipheriv, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { CheckoutInput, CheckoutStart, PaymentEvent, PaymentNotification } from "@/lib/payments/types";

/**
 * Redsys · TPV Virtual por redirección (firma HMAC_SHA256_V1).
 *  1. Ds_MerchantParameters = Base64(JSON de los parámetros DS_MERCHANT_*).
 *  2. Clave del pedido = 3DES-CBC (IV de ceros, relleno con ceros) del número de pedido con la clave secreta del
 *     comercio (decodificada de Base64).
 *  3. Ds_Signature = Base64(HMAC-SHA256(Ds_MerchantParameters, clave del pedido)).
 * La notificación online (POST a /api/pagos/redsys) trae lo mismo; la firma llega en Base64 URL-safe.
 * Variables: REDSYS_MERCHANT_CODE, REDSYS_TERMINAL, REDSYS_SECRET_KEY, REDSYS_ENV=test|production.
 */

export const REDSYS_URLS = {
  test: "https://sis-t.redsys.es:25443/sis/realizarPago",
  production: "https://sis.redsys.es/sis/realizarPago",
} as const;

export interface RedsysConfig {
  merchantCode: string;
  terminal: string;
  /** Clave secreta SHA-256 del comercio (Base64), del panel de Redsys. */
  secretKey: string;
  env: "test" | "production";
}

export function redsysConfig(env: Record<string, string | undefined> = process.env): RedsysConfig | null {
  const merchantCode = env.REDSYS_MERCHANT_CODE?.trim();
  const secretKey = env.REDSYS_SECRET_KEY?.trim();
  if (!merchantCode || !secretKey) return null;
  return { merchantCode, terminal: env.REDSYS_TERMINAL?.trim() || "1", secretKey, env: env.REDSYS_ENV === "production" ? "production" : "test" };
}

/** Número de pedido válido para Redsys: 12 caracteres, 4 primeros numéricos y el resto alfanumérico. */
export function newOrderRef(now = Date.now()): string {
  const digits = String(Math.floor(now / 1000) % 10000).padStart(4, "0");
  const alphabet = "0123456789ABCDEFGHJKLMNPQRSTUVWXYZ";
  const bytes = randomBytes(8);
  return digits + [...bytes].map((b) => alphabet[b % alphabet.length]).join("");
}

export const encodeParams = (params: Record<string, string>): string => Buffer.from(JSON.stringify(params), "utf8").toString("base64");

/** Decodifica Ds_MerchantParameters (admite Base64 normal y URL-safe). */
export function decodeParams(b64: string): Record<string, string> {
  const json = Buffer.from(b64.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");
  const o = JSON.parse(json) as Record<string, unknown>;
  const out: Record<string, string> = {};
  // Un «%» que no es un escape (p. ej. en la descripción) no debe tumbar toda la notificación: ese campo queda tal cual.
  const safe = (x: string) => { try { return decodeURIComponent(x); } catch { return x; } };
  for (const [k, v] of Object.entries(o)) out[k] = v == null ? "" : safe(String(v));
  return out;
}

/** Clave derivada del pedido: 3DES-CBC (IV de ceros, relleno con ceros hasta múltiplo de 8). */
export function orderKey(secretKeyB64: string, order: string): Buffer {
  const key = Buffer.from(secretKeyB64, "base64");
  const data = Buffer.from(order, "utf8");
  const padded = Buffer.concat([data, Buffer.alloc((8 - (data.length % 8)) % 8)]);
  const cipher = createCipheriv("des-ede3-cbc", key, Buffer.alloc(8));
  cipher.setAutoPadding(false);
  return Buffer.concat([cipher.update(padded), cipher.final()]);
}

/** Firma (Base64 estándar) de unos parámetros ya codificados para un pedido. */
export function signParams(merchantParamsB64: string, order: string, secretKeyB64: string): string {
  return createHmac("sha256", orderKey(secretKeyB64, order)).update(merchantParamsB64).digest("base64");
}

const urlSafe = (s: string) => s.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/** Compara la firma recibida (Base64 o Base64 URL-safe) con la calculada, en tiempo constante. */
export function verifySignature(merchantParamsB64: string, signature: string, order: string, secretKeyB64: string): boolean {
  const a = Buffer.from(urlSafe(signParams(merchantParamsB64, order, secretKeyB64)));
  const b = Buffer.from(urlSafe(signature.trim()));
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Formulario que el navegador envía al TPV de Redsys. */
export function buildRedsysCheckout(cfg: RedsysConfig, input: CheckoutInput): CheckoutStart {
  const params: Record<string, string> = {
    DS_MERCHANT_AMOUNT: String(input.amountCents),
    DS_MERCHANT_ORDER: input.orderRef,
    DS_MERCHANT_MERCHANTCODE: cfg.merchantCode,
    DS_MERCHANT_CURRENCY: "978",
    DS_MERCHANT_TRANSACTIONTYPE: "0",
    DS_MERCHANT_TERMINAL: cfg.terminal,
    DS_MERCHANT_MERCHANTURL: input.notifyUrl,
    DS_MERCHANT_URLOK: input.okUrl,
    DS_MERCHANT_URLKO: input.koUrl,
    DS_MERCHANT_PRODUCTDESCRIPTION: input.description.slice(0, 125),
    DS_MERCHANT_MERCHANTNAME: "Ritmya",
    DS_MERCHANT_CONSUMERLANGUAGE: "001",
  };
  const merchantParameters = encodeParams(params);
  return {
    kind: "form",
    action: REDSYS_URLS[cfg.env],
    fields: { Ds_SignatureVersion: "HMAC_SHA256_V1", Ds_MerchantParameters: merchantParameters, Ds_Signature: signParams(merchantParameters, input.orderRef, cfg.secretKey) },
  };
}

/**
 * Verifica y lee una notificación online de Redsys. Devuelve null si la firma no es válida.
 * Ds_Response 0000-0099 = autorizada; cualquier otro código = denegada o cancelada.
 */
export function parseRedsysNotification(cfg: RedsysConfig, form: { Ds_SignatureVersion?: string | null; Ds_MerchantParameters?: string | null; Ds_Signature?: string | null }): PaymentNotification | null {
  if (!form.Ds_MerchantParameters || !form.Ds_Signature) return null;
  if (form.Ds_SignatureVersion && form.Ds_SignatureVersion !== "HMAC_SHA256_V1") return null;
  let p: Record<string, string>;
  try {
    p = decodeParams(form.Ds_MerchantParameters);
  } catch {
    return null;
  }
  const order = p.Ds_Order ?? p.DS_ORDER ?? "";
  if (!order || !verifySignature(form.Ds_MerchantParameters, form.Ds_Signature, order, cfg.secretKey)) return null;
  if ((p.Ds_MerchantCode ?? cfg.merchantCode) !== cfg.merchantCode) return null;
  const code = Number.parseInt(p.Ds_Response ?? "", 10);
  // Solo euros (SEC-01 de la auditoría final): el pedido sale siempre en 978; otra moneda no se abona y queda el error
  // en el pedido para revisarlo a mano.
  const currency = String(p.Ds_Currency ?? p.DS_CURRENCY ?? "978").trim();
  const wrongCurrency = currency !== "978";
  const ok = Number.isFinite(code) && code >= 0 && code <= 99 && !wrongCurrency;
  const amount = Number.parseInt(p.Ds_Amount ?? "", 10);
  return {
    orderRef: order,
    ok,
    amountCents: Number.isFinite(amount) ? amount : null,
    providerRef: p.Ds_AuthorisationCode?.trim() || null,
    error: ok ? null : wrongCurrency ? `Pago en una moneda no esperada (código ${currency}): revísalo a mano en Redsys` : `Pago no autorizado (código ${p.Ds_Response ?? "?"})`,
    raw: p,
  };
}

/**
 * Las devoluciones (Ds_TransactionType 3) también llegan por la notificación online, con el mismo número de pedido:
 * no son un pago (#309). Devuelve el evento a registrar como incidencia, o null si es una autorización normal.
 */
export function redsysEvent(n: PaymentNotification): PaymentEvent | null {
  const type = String(n.raw.Ds_TransactionType ?? n.raw.DS_TRANSACTIONTYPE ?? "0").trim();
  if (type !== "3") return null;
  // En las devoluciones Redsys responde 0900 si se ha hecho.
  const code = Number.parseInt(String(n.raw.Ds_Response ?? ""), 10);
  const success = n.ok || code === 900;
  // Varias devoluciones del mismo pedido (parciales, o una fallida y luego otra correcta) comparten pedido y
  // código: la referencia lleva también importe, fecha, hora y respuesta para que cada una quede como incidencia
  // propia. La misma notificación repetida por Redsys sigue dando la misma referencia (no se duplica).
  const stamp = [n.providerRef ?? "", n.amountCents ?? "", String(n.raw.Ds_Date ?? "").trim(), String(n.raw.Ds_Hour ?? "").trim(), String(n.raw.Ds_Response ?? "").trim()].join("|");
  return {
    kind: "refund",
    orderRef: n.orderRef,
    providerRef: stamp.slice(0, 200),
    eventCode: "DEVOLUCION",
    success,
    amountCents: n.amountCents,
    detail: success ? "Devolución con tarjeta (Redsys)" : `Devolución no realizada (código ${String(n.raw.Ds_Response ?? "?")})`,
    raw: n.raw,
  };
}
