import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
import { buildRedsysCheckout, decodeParams, encodeParams, newOrderRef, orderKey, parseRedsysNotification, redsysConfig, redsysEvent, signParams, verifySignature } from "@/lib/payments/redsys";
import { adyenConfig, adyenHmac, adyenSigningString, createAdyenSession, parseAdyenWebhook, verifyAdyenItem, type AdyenNotificationItem } from "@/lib/payments/adyen";

// Datos públicos de pruebas de Redsys (comercio 999008881, terminal 1).
const REDSYS_TEST = { REDSYS_MERCHANT_CODE: "999008881", REDSYS_TERMINAL: "1", REDSYS_SECRET_KEY: "sq7HjrUOBfKmC576ILgskD5srU870gJ7", REDSYS_ENV: "test" };
const cfg = redsysConfig(REDSYS_TEST)!;

describe("Redsys · firma HMAC_SHA256_V1", () => {
  // Vector calculado aparte con OpenSSL (3DES-CBC del pedido + HMAC-SHA256 de los parámetros).
  const params = "eyJEU19NRVJDSEFOVF9BTU9VTlQiOiIxNDUiLCJEU19NRVJDSEFOVF9PUkRFUiI6IjE0NDYwNjg1ODEiLCJEU19NRVJDSEFOVF9NRVJDSEFOVENPREUiOiI5OTkwMDg4ODEiLCJEU19NRVJDSEFOVF9DVVJSRU5DWSI6Ijk3OCIsIkRTX01FUkNIQU5UX1RSQU5TQUNUSU9OVFlQRSI6IjAiLCJEU19NRVJDSEFOVF9URVJNSU5BTCI6IjEifQ==";

  it("clave del pedido: 3DES-CBC con IV y relleno de ceros", () => {
    expect(orderKey(cfg.secretKey, "1446068581").toString("hex")).toBe("decaf4a139d22921434c30c18e0431af");
  });
  it("firma de los parámetros", () => {
    expect(signParams(params, "1446068581", cfg.secretKey)).toBe("WFo2U4uBjjSMNrb3ISYMD3Vy+wWmPO9eK5iqrnZ8c54=");
  });
  it("acepta la firma en Base64 URL-safe (como llega en la notificación) y rechaza otra", () => {
    expect(verifySignature(params, "WFo2U4uBjjSMNrb3ISYMD3Vy-wWmPO9eK5iqrnZ8c54=", "1446068581", cfg.secretKey)).toBe(true);
    expect(verifySignature(params, "WFo2U4uBjjSMNrb3ISYMD3Vy+wWmPO9eK5iqrnZ8c55=", "1446068581", cfg.secretKey)).toBe(false);
    expect(verifySignature(params, "WFo2U4uBjjSMNrb3ISYMD3Vy+wWmPO9eK5iqrnZ8c54=", "1446068582", cfg.secretKey)).toBe(false);
  });
  it("número de pedido: 12 caracteres y los 4 primeros numéricos", () => {
    for (let i = 0; i < 50; i++) expect(newOrderRef()).toMatch(/^\d{4}[0-9A-Z]{8}$/);
  });
  it("sin claves no hay configuración", () => {
    expect(redsysConfig({})).toBeNull();
    expect(redsysConfig({ ...REDSYS_TEST, REDSYS_ENV: undefined })?.env).toBe("test");
  });
});

describe("Redsys · checkout y notificación", () => {
  const input = { orderRef: "2611ABCD1234", amountCents: 125050, description: "Recarga de saldo · Sello", okUrl: "https://vz.test/ok", koUrl: "https://vz.test/ko", returnUrl: "https://vz.test/vuelta", notifyUrl: "https://vz.test/api/pagos/redsys" };

  it("el formulario lleva los parámetros firmados y va al entorno de pruebas", () => {
    const c = buildRedsysCheckout(cfg, input);
    if (c.kind !== "form") throw new Error("esperaba formulario");
    expect(c.action).toBe("https://sis-t.redsys.es:25443/sis/realizarPago");
    const p = decodeParams(c.fields.Ds_MerchantParameters);
    expect(p).toMatchObject({ DS_MERCHANT_AMOUNT: "125050", DS_MERCHANT_ORDER: "2611ABCD1234", DS_MERCHANT_MERCHANTCODE: "999008881", DS_MERCHANT_CURRENCY: "978", DS_MERCHANT_MERCHANTURL: input.notifyUrl });
    expect(verifySignature(c.fields.Ds_MerchantParameters, c.fields.Ds_Signature, "2611ABCD1234", cfg.secretKey)).toBe(true);
  });

  const notify = (o: Record<string, string>, tamper = false) => {
    const mp = encodeParams(o);
    const sig = signParams(mp, o.Ds_Order, cfg.secretKey).replace(/\+/g, "-").replace(/\//g, "_");
    return { Ds_SignatureVersion: "HMAC_SHA256_V1", Ds_MerchantParameters: mp, Ds_Signature: tamper ? sig.replace(/^./, "A") : sig };
  };

  it("pago autorizado (Ds_Response 0000)", () => {
    const n = parseRedsysNotification(cfg, notify({ Ds_Order: "2611ABCD1234", Ds_Amount: "125050", Ds_Response: "0000", Ds_MerchantCode: "999008881", Ds_AuthorisationCode: "123456", Ds_Date: "04%2F11%2F2026" }));
    expect(n).toMatchObject({ orderRef: "2611ABCD1234", ok: true, amountCents: 125050, providerRef: "123456", error: null });
    expect(n?.raw.Ds_Date).toBe("04/11/2026");
  });
  it("pago denegado (Ds_Response 0190)", () => {
    const n = parseRedsysNotification(cfg, notify({ Ds_Order: "2611ABCD1234", Ds_Amount: "125050", Ds_Response: "0190", Ds_MerchantCode: "999008881" }));
    expect(n?.ok).toBe(false);
    expect(n?.error).toContain("0190");
  });
  it("una devolución (tipo 3) es un evento, no un pago (#309)", () => {
    const n = parseRedsysNotification(cfg, notify({ Ds_Order: "2611ABCD1234", Ds_Amount: "125050", Ds_Response: "0900", Ds_TransactionType: "3" }))!;
    expect(redsysEvent(n)).toMatchObject({ kind: "refund", orderRef: "2611ABCD1234", amountCents: 125050, success: true });
    const pay = parseRedsysNotification(cfg, notify({ Ds_Order: "2611ABCD1234", Ds_Amount: "125050", Ds_Response: "0000", Ds_TransactionType: "0" }))!;
    expect(redsysEvent(pay)).toBeNull();
  });
  it("un «%» suelto en un campo no invalida la notificación", () => {
    const n = parseRedsysNotification(cfg, notify({ Ds_Order: "2611ABCD1234", Ds_Amount: "125050", Ds_Response: "0000", Ds_MerchantCode: "999008881", Ds_ProductDescription: "Recarga 100% saldo" }));
    expect(n).toMatchObject({ orderRef: "2611ABCD1234", ok: true });
  });
  it("dos devoluciones del mismo pedido son incidencias distintas; la misma notificación repetida, no", () => {
    const ev = (amount: string, hour: string) =>
      redsysEvent(parseRedsysNotification(cfg, notify({ Ds_Order: "2611ABCD1234", Ds_Amount: amount, Ds_Response: "0900", Ds_TransactionType: "3", Ds_Date: "08/11/2026", Ds_Hour: hour }))!)!;
    expect(ev("5000", "10:00").providerRef).not.toBe(ev("7000", "11:30").providerRef);
    expect(ev("5000", "10:00").providerRef).toBe(ev("5000", "10:00").providerRef);
  });
  it("firma manipulada o de otro comercio: se descarta", () => {
    expect(parseRedsysNotification(cfg, notify({ Ds_Order: "2611ABCD1234", Ds_Amount: "1", Ds_Response: "0000" }, true))).toBeNull();
    expect(parseRedsysNotification(cfg, notify({ Ds_Order: "2611ABCD1234", Ds_Amount: "1", Ds_Response: "0000", Ds_MerchantCode: "111111111" }))).toBeNull();
    expect(parseRedsysNotification(cfg, { Ds_MerchantParameters: "no-es-base64", Ds_Signature: "x" })).toBeNull();
  });
  it("una autorización en otra moneda no se abona (SEC-01, auditoría final)", () => {
    const usd = parseRedsysNotification(cfg, notify({ Ds_Order: "2611ABCD1234", Ds_Amount: "125050", Ds_Response: "0000", Ds_MerchantCode: "999008881", Ds_Currency: "840" }))!;
    expect(usd.ok).toBe(false);
    expect(usd.error).toMatch(/moneda/);
    const eur = parseRedsysNotification(cfg, notify({ Ds_Order: "2611ABCD1234", Ds_Amount: "125050", Ds_Response: "0000", Ds_MerchantCode: "999008881", Ds_Currency: "978" }))!;
    expect(eur.ok).toBe(true);
  });
});

describe("Adyen · HMAC del webhook", () => {
  // Ejemplo de la documentación de Adyen (clave HMAC de muestra), comprobado con OpenSSL.
  const key = "44782DEF547AAA06C910C43932B1EB0C71FC68D9D0C057550C48EC2ACF6BA056";
  const item: AdyenNotificationItem = {
    pspReference: "7914073381342284",
    merchantAccountCode: "TestMerchant",
    merchantReference: "TestPayment-1407325143704",
    amount: { value: 1130, currency: "EUR" },
    eventCode: "AUTHORISATION",
    success: "true",
  };

  it("cadena firmada y firma", () => {
    expect(adyenSigningString(item)).toBe("7914073381342284::TestMerchant:TestPayment-1407325143704:1130:EUR:AUTHORISATION:true");
    expect(adyenHmac(item, key)).toBe("coqCmt/IZ4E3CzPvMY8zTjQVL5hYJUiBRg8UU+iCWo0=");
  });
  it("verifica y rechaza manipulaciones", () => {
    expect(verifyAdyenItem({ ...item, additionalData: { hmacSignature: "coqCmt/IZ4E3CzPvMY8zTjQVL5hYJUiBRg8UU+iCWo0=" } }, key)).toBe(true);
    expect(verifyAdyenItem({ ...item, amount: { value: 1, currency: "EUR" }, additionalData: { hmacSignature: "coqCmt/IZ4E3CzPvMY8zTjQVL5hYJUiBRg8UU+iCWo0=" } }, key)).toBe(false);
    expect(verifyAdyenItem(item, key)).toBe(false);
  });
  it("del webhook solo salen los pagos firmados de nuestra cuenta", () => {
    const acfg = adyenConfig({ ADYEN_API_KEY: "k", ADYEN_MERCHANT_ACCOUNT: "TestMerchant", ADYEN_HMAC_KEY: key })!;
    const good = { ...item, additionalData: { hmacSignature: adyenHmac(item, key) } };
    const refused = { ...item, success: "false", reason: "Refused" };
    const body = {
      live: "false",
      notificationItems: [
        { NotificationRequestItem: good },
        { NotificationRequestItem: { ...refused, additionalData: { hmacSignature: adyenHmac(refused, key) } } },
        { NotificationRequestItem: { ...item, additionalData: { hmacSignature: "falsa" } } },
      ],
    };
    const r = parseAdyenWebhook(acfg, body);
    expect(r.invalid).toBe(1);
    expect(r.payments).toHaveLength(2);
    expect(r.payments[0]).toMatchObject({ orderRef: "TestPayment-1407325143704", ok: true, amountCents: 1130, providerRef: "7914073381342284" });
    expect(r.payments[1]).toMatchObject({ ok: false, error: "Refused" });
  });
  it("crea la sesión alojada y devuelve la URL de pago", async () => {
    const acfg = adyenConfig({ ADYEN_API_KEY: "k", ADYEN_MERCHANT_ACCOUNT: "TestMerchant", ADYEN_HMAC_KEY: key })!;
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ id: "CS123", url: "https://checkoutshopper-test.adyen.com/checkoutshopper/v1/pay/x" }), { status: 201 }));
    const r = await createAdyenSession(acfg, { orderRef: "2611ABCD1234", amountCents: 50000, description: "Recarga", okUrl: "https://vz.test/ok", koUrl: "https://vz.test/ko", returnUrl: "https://vz.test/dinero?pedido=2611ABCD1234", notifyUrl: "" }, fetchMock as unknown as typeof fetch);
    expect(r).toEqual({ kind: "redirect", url: "https://checkoutshopper-test.adyen.com/checkoutshopper/v1/pay/x", providerRef: "CS123" });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://checkout-test.adyen.com/v71/sessions");
    expect(JSON.parse(String(init.body))).toMatchObject({ merchantAccount: "TestMerchant", reference: "2611ABCD1234", amount: { currency: "EUR", value: 50000 }, mode: "hosted" });
    // Adyen vuelve a returnUrl también si el pago se rechaza o se cancela: nunca a la URL de «pago correcto» (#308).
    expect(JSON.parse(String(init.body)).returnUrl).toBe("https://vz.test/dinero?pedido=2611ABCD1234");
  });
  it("devoluciones y contracargos salen como eventos, no como pagos (#309)", () => {
    const acfg = adyenConfig({ ADYEN_API_KEY: "k", ADYEN_MERCHANT_ACCOUNT: "TestMerchant", ADYEN_HMAC_KEY: key })!;
    const sign = (i: AdyenNotificationItem) => ({ NotificationRequestItem: { ...i, additionalData: { hmacSignature: adyenHmac(i, key) } } });
    const refund: AdyenNotificationItem = { ...item, pspReference: "R1", originalReference: "7914073381342284", eventCode: "REFUND" };
    const chargeback: AdyenNotificationItem = { ...item, pspReference: "C1", eventCode: "CHARGEBACK", reason: "Fraud" };
    const refundFailed: AdyenNotificationItem = { ...item, pspReference: "R2", eventCode: "REFUND", success: "false" };
    const capture: AdyenNotificationItem = { ...item, pspReference: "K1", eventCode: "CAPTURE" };
    const r = parseAdyenWebhook(acfg, { notificationItems: [sign(refund), sign(chargeback), sign(refundFailed), sign(capture)] });
    expect(r.payments).toHaveLength(0);
    expect(r.events).toHaveLength(2);
    expect(r.events[0]).toMatchObject({ kind: "refund", orderRef: "TestPayment-1407325143704", providerRef: "R1", eventCode: "REFUND", amountCents: 1130, success: true });
    expect(r.events[1]).toMatchObject({ kind: "chargeback", providerRef: "C1" });
    expect(r.events[1].detail).toContain("Fraud");
  });
  it("los avisos a favor (devolución fallida, contracargo revertido, prearbitraje ganado) no son devoluciones ni contracargos (E9)", () => {
    const acfg = adyenConfig({ ADYEN_API_KEY: "k", ADYEN_MERCHANT_ACCOUNT: "TestMerchant", ADYEN_HMAC_KEY: key })!;
    const sign = (i: AdyenNotificationItem) => ({ NotificationRequestItem: { ...i, additionalData: { hmacSignature: adyenHmac(i, key) } } });
    const codes = ["REFUND_FAILED", "REFUNDED_REVERSED", "CHARGEBACK_REVERSED", "PREARBITRATION_WON"];
    const r = parseAdyenWebhook(acfg, { notificationItems: codes.map((c, n) => sign({ ...item, pspReference: `F${n}`, eventCode: c })) });
    expect(r.events.map((e) => e.kind)).toEqual(["favorable", "favorable", "favorable", "favorable"]);
    const lost = parseAdyenWebhook(acfg, { notificationItems: [sign({ ...item, pspReference: "L1", eventCode: "PREARBITRATION_LOST" })] });
    expect(lost.events[0]).toMatchObject({ kind: "chargeback" });
  });
  it("en live hace falta el prefijo", () => {
    expect(adyenConfig({ ADYEN_API_KEY: "k", ADYEN_MERCHANT_ACCOUNT: "m", ADYEN_HMAC_KEY: "00", ADYEN_ENV: "live" })).toBeNull();
  });
});
