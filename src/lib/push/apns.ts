import "server-only";
import { connect, constants, type ClientHttp2Session } from "node:http2";
import { createPrivateKey, sign } from "node:crypto";

/**
 * Envío a APNs (Apple Push Notification service) por HTTP/2 con autenticación por token (JWT ES256 firmado con la
 * clave .p8 de Apple Developer → Keys, con «Apple Push Notifications service (APNs)» activado). Sin dependencias.
 *
 * Variables: APNS_PRIVATE_KEY (contenido del .p8; vale con los saltos de línea como \n) y APNS_KEY_ID. El equipo y el
 * bundle tienen los valores de Ritmya (APNS_TEAM_ID / APPLE_TEAM_ID, APNS_BUNDLE_ID). Sin clave no se envía nada.
 */

export type ApnsEnvironment = "production" | "sandbox";

export interface ApnsConfig {
  teamId: string;
  keyId: string;
  bundleId: string;
  privateKey: string;
}

export function apnsConfig(env: Record<string, string | undefined> = process.env): ApnsConfig | null {
  const raw = env.APNS_PRIVATE_KEY?.trim();
  const keyId = env.APNS_KEY_ID?.trim();
  if (!raw || !keyId) return null;
  return {
    teamId: env.APNS_TEAM_ID?.trim() || env.APPLE_TEAM_ID?.trim() || "XLY28WMXMM",
    keyId,
    bundleId: env.APNS_BUNDLE_ID?.trim() || "com.majotek.ritmya",
    privateKey: raw.replace(/\\n/g, "\n"),
  };
}

const HOSTS: Record<ApnsEnvironment, string> = {
  production: "https://api.push.apple.com",
  sandbox: "https://api.sandbox.push.apple.com",
};

const b64url = (v: string | Buffer) => Buffer.from(v).toString("base64url");

/** JWT del proveedor: Apple lo acepta durante una hora y pide no renovarlo más de una vez cada 20 minutos. */
export function apnsJwt(cfg: ApnsConfig, nowSeconds = Math.floor(Date.now() / 1000)): string {
  const input = `${b64url(JSON.stringify({ alg: "ES256", kid: cfg.keyId }))}.${b64url(JSON.stringify({ iss: cfg.teamId, iat: nowSeconds }))}`;
  const signature = sign("sha256", Buffer.from(input), { key: createPrivateKey(cfg.privateKey), dsaEncoding: "ieee-p1363" });
  return `${input}.${b64url(signature)}`;
}

let cachedJwt: { key: string; token: string; at: number } | null = null;
function currentJwt(cfg: ApnsConfig): string {
  const now = Math.floor(Date.now() / 1000);
  const key = `${cfg.teamId}:${cfg.keyId}`;
  if (cachedJwt && cachedJwt.key === key && now - cachedJwt.at < 40 * 60) return cachedJwt.token;
  cachedJwt = { key, token: apnsJwt(cfg, now), at: now };
  return cachedJwt.token;
}

export interface PushMessage {
  title: string;
  body?: string | null;
  /** Ruta del panel que se abre al tocar la notificación (relativa: /app/...). */
  href?: string | null;
}

/** Cuerpo de la notificación: título y texto recortados (APNs admite 4 KB) y la ruta a abrir. */
export function apnsPayload(msg: PushMessage): string {
  const alert: { title: string; body?: string } = { title: msg.title.slice(0, 120) };
  const body = msg.body?.trim();
  if (body) alert.body = body.length > 400 ? `${body.slice(0, 399)}…` : body;
  const href = msg.href && msg.href.startsWith("/") && !msg.href.startsWith("//") ? msg.href.slice(0, 500) : undefined;
  return JSON.stringify({ aps: { alert, sound: "default" }, ...(href ? { href } : {}) });
}

export type ApnsResult =
  | { ok: true }
  /** El token ya no vale (app borrada, permiso retirado…): hay que olvidarlo. */
  | { ok: false; gone: true; reason: string }
  /** El token es del otro entorno (build de Xcode ↔ TestFlight/App Store). */
  | { ok: false; wrongEnvironment: true; reason: string }
  | { ok: false; reason: string };

/** Interpreta la respuesta de APNs (https://developer.apple.com/documentation/usernotifications/handling-notification-responses-from-apns). */
export function classifyApnsResponse(status: number, reason: string | undefined): ApnsResult {
  if (status === 200) return { ok: true };
  const r = reason ?? `HTTP ${status}`;
  if (status === 410 || r === "Unregistered" || r === "ExpiredToken") return { ok: false, gone: true, reason: r };
  if (r === "BadDeviceToken" || r === "DeviceTokenNotForTopic") return { ok: false, wrongEnvironment: true, reason: r };
  return { ok: false, reason: r };
}

function request(session: ClientHttp2Session, cfg: ApnsConfig, token: string, payload: string): Promise<ApnsResult> {
  return new Promise((resolve) => {
    const req = session.request({
      [constants.HTTP2_HEADER_METHOD]: "POST",
      [constants.HTTP2_HEADER_PATH]: `/3/device/${token}`,
      authorization: `bearer ${currentJwt(cfg)}`,
      "apns-topic": cfg.bundleId,
      "apns-push-type": "alert",
      "apns-priority": "10",
      "content-type": "application/json",
    });
    let status = 0;
    let data = "";
    req.setEncoding("utf8");
    req.setTimeout(10_000, () => {
      req.close();
      resolve({ ok: false, reason: "APNs no respondió en 10 s" });
    });
    req.on("response", (h) => (status = Number(h[constants.HTTP2_HEADER_STATUS] ?? 0)));
    req.on("data", (c: Buffer | string) => (data += c.toString()));
    req.on("end", () => {
      let reason: string | undefined;
      try {
        reason = data ? (JSON.parse(data) as { reason?: string }).reason : undefined;
      } catch {
        /* cuerpo no JSON */
      }
      resolve(classifyApnsResponse(status, reason));
    });
    req.on("error", (e) => resolve({ ok: false, reason: e.message }));
    req.end(payload);
  });
}

/**
 * Manda la misma notificación a varios tokens de un entorno por una sola conexión HTTP/2. Devuelve el resultado de cada
 * token (en el mismo orden). Nunca lanza.
 */
export async function sendToTokens(cfg: ApnsConfig, environment: ApnsEnvironment, tokens: string[], msg: PushMessage): Promise<ApnsResult[]> {
  if (!tokens.length) return [];
  const payload = apnsPayload(msg);
  let session: ClientHttp2Session | null = null;
  try {
    session = connect(HOSTS[environment]);
    session.on("error", () => {}); // los fallos llegan por cada petición
    const s = session;
    // De 500 en 500: APNs limita las peticiones simultáneas por conexión (envíos a todos los creadores).
    const out: ApnsResult[] = [];
    for (let i = 0; i < tokens.length; i += 500) out.push(...(await Promise.all(tokens.slice(i, i + 500).map((t) => request(s, cfg, t, payload)))));
    return out;
  } catch (e) {
    const reason = e instanceof Error ? e.message : String(e);
    return tokens.map(() => ({ ok: false as const, reason }));
  } finally {
    session?.close();
  }
}
