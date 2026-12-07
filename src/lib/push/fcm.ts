import "server-only";
import { createPrivateKey, sign } from "node:crypto";
import type { PushMessage } from "@/lib/push/apns";

/**
 * Envío a Firebase Cloud Messaging (app de Android) por la API HTTP v1, con una cuenta de servicio de Google (JWT RS256
 * → token OAuth de https://oauth2.googleapis.com/token). Sin dependencias, como apns.ts.
 *
 * Variable: FCM_SERVICE_ACCOUNT, el JSON de la cuenta de servicio (Firebase → Configuración del proyecto → Cuentas de
 * servicio → Generar nueva clave privada), entero en una línea. Sin ella no se manda nada a Android.
 */

export interface FcmConfig {
  projectId: string;
  clientEmail: string;
  privateKey: string;
}

export function fcmConfig(env: Record<string, string | undefined> = process.env): FcmConfig | null {
  const raw = env.FCM_SERVICE_ACCOUNT?.trim();
  if (!raw) return null;
  try {
    const j = JSON.parse(raw) as { project_id?: unknown; client_email?: unknown; private_key?: unknown };
    if (typeof j.project_id !== "string" || typeof j.client_email !== "string" || typeof j.private_key !== "string") return null;
    if (!j.project_id || !j.client_email || !j.private_key) return null;
    return { projectId: j.project_id, clientEmail: j.client_email, privateKey: j.private_key.replace(/\\n/g, "\n") };
  } catch {
    return null;
  }
}

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const SCOPE = "https://www.googleapis.com/auth/firebase.messaging";
const b64url = (v: string | Buffer) => Buffer.from(v).toString("base64url");

/** Afirmación JWT de la cuenta de servicio (vale una hora) para pedir el token OAuth. */
export function fcmAssertion(cfg: FcmConfig, nowSeconds = Math.floor(Date.now() / 1000)): string {
  const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = b64url(JSON.stringify({ iss: cfg.clientEmail, scope: SCOPE, aud: TOKEN_URL, iat: nowSeconds, exp: nowSeconds + 3600 }));
  const input = `${header}.${claims}`;
  return `${input}.${b64url(sign("sha256", Buffer.from(input), createPrivateKey(cfg.privateKey)))}`;
}

let cachedToken: { key: string; token: string; until: number } | null = null;
async function accessToken(cfg: FcmConfig): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const key = `${cfg.projectId}:${cfg.clientEmail}`;
  if (cachedToken && cachedToken.key === key && now < cachedToken.until) return cachedToken.token;
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: fcmAssertion(cfg, now) }),
    signal: AbortSignal.timeout(10_000),
  });
  const j = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error?: string };
  if (!res.ok || !j.access_token) throw new Error(`FCM OAuth: ${j.error ?? `HTTP ${res.status}`}`);
  // Se renueva 5 minutos antes de que caduque.
  cachedToken = { key, token: j.access_token, until: now + Math.max(60, (j.expires_in ?? 3600) - 300) };
  return cachedToken.token;
}

/**
 * Canal de notificaciones de la app de Android (MainActivity.PUSH_CHANNEL_ID): sin él, Firebase usa «Miscellaneous» y, si
 * el usuario lo silencia, deja de recibir todos los avisos (L-A1 del code review final).
 */
export const PUSH_CHANNEL_ID = "ritmya_avisos";

/** Mensaje de FCM: notificación con título y texto recortados y la ruta a abrir en `data.href` (como en iOS). */
export function fcmMessage(token: string, msg: PushMessage): object {
  const body = msg.body?.trim();
  const href = msg.href && msg.href.startsWith("/") && !msg.href.startsWith("//") ? msg.href.slice(0, 500) : undefined;
  return {
    message: {
      token,
      notification: { title: msg.title.slice(0, 120), ...(body ? { body: body.length > 400 ? `${body.slice(0, 399)}…` : body } : {}) },
      ...(href ? { data: { href } } : {}),
      android: { priority: "high", notification: { sound: "default", channel_id: PUSH_CHANNEL_ID } },
    },
  };
}

export type FcmResult =
  | { ok: true }
  /** El token ya no vale (app desinstalada, token de otro proyecto…): hay que olvidarlo. */
  | { ok: false; gone: true; reason: string }
  | { ok: false; reason: string };

interface FcmError {
  error?: { status?: string; message?: string; details?: { "@type"?: string; errorCode?: string }[] };
}

/** Interpreta la respuesta de FCM (https://firebase.google.com/docs/reference/fcm/rest/v1/ErrorCode). */
export function classifyFcmResponse(status: number, body: FcmError | null): FcmResult {
  if (status === 200) return { ok: true };
  const code = body?.error?.details?.find((d) => d.errorCode)?.errorCode ?? body?.error?.status;
  const reason = code ?? `HTTP ${status}`;
  // Solo UNREGISTERED dice que el token ha muerto. SENDER_ID_MISMATCH o un 404 sin código suelen ser la configuración del
  // servidor (FCM_SERVICE_ACCOUNT de otro proyecto de Firebase): olvidarlos borraba de golpe todos los móviles Android al
  // primer envío (auditoría post-Joan). Quedan como error, que se reporta.
  if (code === "UNREGISTERED") return { ok: false, gone: true, reason };
  // INVALID_ARGUMENT también sale con un mensaje mal formado: solo se olvida el token si el error habla de él.
  if (code === "INVALID_ARGUMENT" && /registration token/i.test(body?.error?.message ?? "")) return { ok: false, gone: true, reason };
  return { ok: false, reason };
}

/** Manda la misma notificación a varios tokens de FCM (uno por petición, de 100 en 100). Nunca lanza. */
export async function sendToFcmTokens(cfg: FcmConfig, tokens: string[], msg: PushMessage): Promise<FcmResult[]> {
  if (!tokens.length) return [];
  let bearer: string;
  try {
    bearer = await accessToken(cfg);
  } catch (e) {
    const reason = e instanceof Error ? e.message : String(e);
    return tokens.map(() => ({ ok: false, reason }));
  }
  const url = `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/messages:send`;
  const one = async (token: string): Promise<FcmResult> => {
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { authorization: `Bearer ${bearer}`, "content-type": "application/json" },
        body: JSON.stringify(fcmMessage(token, msg)),
        signal: AbortSignal.timeout(10_000),
      });
      return classifyFcmResponse(res.status, res.ok ? null : ((await res.json().catch(() => null)) as FcmError | null));
    } catch (e) {
      return { ok: false, reason: e instanceof Error ? e.message : String(e) };
    }
  };
  const out: FcmResult[] = [];
  for (let i = 0; i < tokens.length; i += 100) out.push(...(await Promise.all(tokens.slice(i, i + 100).map(one))));
  return out;
}
