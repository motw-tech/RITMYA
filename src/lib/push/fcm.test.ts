import { afterEach, describe, expect, it, vi } from "vitest";
import { generateKeyPairSync, verify } from "node:crypto";

vi.mock("server-only", () => ({}));
const { classifyFcmResponse, fcmAssertion, fcmConfig, fcmMessage, sendToFcmTokens } = await import("@/lib/push/fcm");

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const PEM = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
const CFG = { projectId: "ritmya-app", clientEmail: "push@ritmya-app.iam.gserviceaccount.com", privateKey: PEM };
const TOKEN = `dQw4w9WgXcQ:APA91b${"Fx_9-k".repeat(25)}`;

describe("fcmConfig", () => {
  it("sin cuenta de servicio, o con un JSON incompleto o roto, no hay configuración", () => {
    expect(fcmConfig({})).toBeNull();
    expect(fcmConfig({ FCM_SERVICE_ACCOUNT: "no es json" })).toBeNull();
    expect(fcmConfig({ FCM_SERVICE_ACCOUNT: JSON.stringify({ project_id: "p", client_email: "e" }) })).toBeNull();
  });
  it("lee el JSON de la cuenta de servicio (con los saltos de línea escritos como \\n)", () => {
    const raw = JSON.stringify({ type: "service_account", project_id: "p1", client_email: "a@p1.iam.gserviceaccount.com", private_key: "-----BEGIN\\nabc\\n-----END" });
    expect(fcmConfig({ FCM_SERVICE_ACCOUNT: raw })).toEqual({ projectId: "p1", clientEmail: "a@p1.iam.gserviceaccount.com", privateKey: "-----BEGIN\nabc\n-----END" });
  });
});

describe("fcmAssertion", () => {
  it("JWT RS256 para el token OAuth de Google, firma verificable", () => {
    const jwt = fcmAssertion(CFG, 1_700_000_000);
    const [h, p, s] = jwt.split(".");
    expect(JSON.parse(Buffer.from(h, "base64url").toString())).toEqual({ alg: "RS256", typ: "JWT" });
    expect(JSON.parse(Buffer.from(p, "base64url").toString())).toEqual({
      iss: CFG.clientEmail,
      scope: "https://www.googleapis.com/auth/firebase.messaging",
      aud: "https://oauth2.googleapis.com/token",
      iat: 1_700_000_000,
      exp: 1_700_003_600,
    });
    expect(verify("sha256", Buffer.from(`${h}.${p}`), publicKey, Buffer.from(s, "base64url"))).toBe(true);
  });
});

describe("fcmMessage", () => {
  it("título, texto y ruta del panel en data.href", () => {
    expect(fcmMessage(TOKEN, { title: "Nueva propuesta", body: "Entra en «Verano»", href: "/app/creador/campanas" })).toEqual({
      message: {
        token: TOKEN,
        notification: { title: "Nueva propuesta", body: "Entra en «Verano»" },
        data: { href: "/app/creador/campanas" },
        android: { priority: "high", notification: { sound: "default", channel_id: "ritmya_avisos" } },
      },
    });
  });
  it("nunca una URL de fuera y recorta textos largos", () => {
    const m = fcmMessage(TOKEN, { title: "t".repeat(500), body: "b".repeat(5000), href: "https://malo.example" }) as { message: { notification: { title: string; body: string }; data?: unknown } };
    expect(m.message.data).toBeUndefined();
    expect(m.message.notification.title).toHaveLength(120);
    expect(m.message.notification.body).toHaveLength(400);
  });
});

describe("classifyFcmResponse", () => {
  it("200 enviado; UNREGISTERED: el token ya no vale; de otro proyecto o 404 sin código: error de configuración, se conserva", () => {
    expect(classifyFcmResponse(200, null)).toEqual({ ok: true });
    expect(classifyFcmResponse(404, { error: { status: "NOT_FOUND", details: [{ errorCode: "UNREGISTERED" }] } })).toMatchObject({ gone: true, reason: "UNREGISTERED" });
    // Auditoría post-Joan: con la cuenta de servicio de otro proyecto, todos los envíos fallan así; no se borran los tokens.
    expect(classifyFcmResponse(404, null)).toEqual({ ok: false, reason: "HTTP 404" });
    expect(classifyFcmResponse(403, { error: { status: "PERMISSION_DENIED", details: [{ errorCode: "SENDER_ID_MISMATCH" }] } })).toEqual({ ok: false, reason: "SENDER_ID_MISMATCH" });
  });
  it("INVALID_ARGUMENT solo olvida el token si el error habla de él", () => {
    expect(classifyFcmResponse(400, { error: { status: "INVALID_ARGUMENT", message: "The registration token is not a valid FCM registration token" } })).toMatchObject({ gone: true });
    const r = classifyFcmResponse(400, { error: { status: "INVALID_ARGUMENT", message: "Invalid JSON payload" } });
    expect(r.ok).toBe(false);
    expect("gone" in r).toBe(false);
  });
  it("cuota o fallo de FCM: no se borra nada", () => {
    const r = classifyFcmResponse(429, { error: { status: "RESOURCE_EXHAUSTED", details: [{ errorCode: "QUOTA_EXCEEDED" }] } });
    expect(r).toEqual({ ok: false, reason: "QUOTA_EXCEEDED" });
  });
});

describe("sendToFcmTokens", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("pide el token OAuth y manda un mensaje por token", async () => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
      calls.push(url);
      if (url.startsWith("https://oauth2.googleapis.com/")) return new Response(JSON.stringify({ access_token: "ya29.x", expires_in: 3600 }));
      expect((init.headers as Record<string, string>).authorization).toBe("Bearer ya29.x");
      const token = JSON.parse(String(init.body)).message.token as string;
      return token.endsWith("z")
        ? new Response(JSON.stringify({ error: { status: "NOT_FOUND", details: [{ errorCode: "UNREGISTERED" }] } }), { status: 404 })
        : new Response(JSON.stringify({ name: "projects/ritmya-app/messages/1" }));
    }));
    const out = await sendToFcmTokens(CFG, [TOKEN, `${TOKEN}z`], { title: "Hola" });
    expect(out[0]).toEqual({ ok: true });
    expect(out[1]).toMatchObject({ gone: true });
    expect(calls.filter((u) => u.includes("fcm.googleapis.com/v1/projects/ritmya-app/messages:send"))).toHaveLength(2);
  });
  it("sin token OAuth, ningún envío (y no lanza)", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "invalid_grant" }), { status: 400 })));
    const out = await sendToFcmTokens({ ...CFG, clientEmail: "otra@x.iam.gserviceaccount.com" }, [TOKEN], { title: "Hola" });
    expect(out).toEqual([{ ok: false, reason: "FCM OAuth: invalid_grant" }]);
  });
});
