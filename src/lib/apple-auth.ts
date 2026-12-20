import "server-only";
import { createPrivateKey, sign } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { reportError } from "@/lib/db";

/**
 * Sign in with Apple: guardar los tokens de Apple al entrar y revocarlos al borrar la cuenta. App Store (guía
 * 5.1.1(v)) exige la revocación cuando la app permite borrar la cuenta y ofrece «Iniciar sesión con Apple».
 *
 * Para revocar hace falta la clave .p8 de Apple Developer (Keys → «Ritmya Sign in with Apple») en APPLE_PRIVATE_KEY
 * (el contenido del archivo; vale con los saltos de línea escritos como \n). Sin ella no se revoca, se avisa en el
 * registro de errores y la baja sigue adelante: nunca se bloquea el borrado de una cuenta por esto.
 */

const APPLE_AUD = "https://appleid.apple.com";
export const APPLE_REVOKE_URL = "https://appleid.apple.com/auth/revoke";

export interface AppleConfig {
  teamId: string;
  keyId: string;
  clientId: string; // Services ID de la web (es el que emite los tokens del flujo OAuth de Supabase)
  privateKey: string;
}

/** Configuración desde el entorno; null si falta la clave .p8. Los identificadores tienen los valores de Ritmya. */
export function appleConfig(env: Record<string, string | undefined> = process.env): AppleConfig | null {
  const raw = env.APPLE_PRIVATE_KEY?.trim();
  if (!raw) return null;
  return {
    teamId: env.APPLE_TEAM_ID?.trim() || "XLY28WMXMM",
    keyId: env.APPLE_KEY_ID?.trim() || "PAYT6N6WPZ",
    clientId: env.APPLE_SERVICES_ID?.trim() || "com.majotek.ritmya.web",
    privateKey: raw.replace(/\\n/g, "\n"),
  };
}

const b64url = (v: string | Buffer) => Buffer.from(v).toString("base64url");

/** client_secret de Apple: JWT ES256 de corta duración (5 minutos basta para una llamada). */
export function appleClientSecret(cfg: AppleConfig, nowSeconds = Math.floor(Date.now() / 1000)): string {
  const header = { alg: "ES256", kid: cfg.keyId, typ: "JWT" };
  const payload = { iss: cfg.teamId, iat: nowSeconds, exp: nowSeconds + 300, aud: APPLE_AUD, sub: cfg.clientId };
  const input = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(payload))}`;
  const signature = sign("sha256", Buffer.from(input), { key: createPrivateKey(cfg.privateKey), dsaEncoding: "ieee-p1363" });
  return `${input}.${b64url(signature)}`;
}

/** Guarda los tokens de Apple recibidos al entrar (solo si llega alguno). Un fallo no impide entrar. */
export async function saveAppleTokens(userId: string, tokens: { refresh?: string | null; access?: string | null }) {
  const refresh = tokens.refresh?.trim() || null;
  const access = tokens.access?.trim() || null;
  if (!refresh && !access) return;
  const admin = createAdminClient();
  // Si esta vez no llega el refresh token (Apple solo lo da en algunos intercambios), se conserva el que ya había.
  const row: { user_id: string; access_token: string | null; updated_at: string; refresh_token?: string } = { user_id: userId, access_token: access, updated_at: new Date().toISOString() };
  if (refresh) row.refresh_token = refresh;
  const { error } = await admin.from("apple_tokens").upsert(row, { onConflict: "user_id" });
  if (error) reportError("apple: guardar tokens", error, { userId });
}

type TokenRow = { id: string; refresh_token: string | null; access_token: string | null; revoke_attempts?: number | null };

/** Llama a Apple con el token de la fila. true = revocado. */
async function revokeRow(row: TokenRow, cfg: AppleConfig, doFetch: typeof fetch): Promise<{ ok: true } | { ok: false; error: string }> {
  const [token, hint] = row.refresh_token ? [row.refresh_token, "refresh_token"] : [row.access_token ?? "", "access_token"];
  try {
    const res = await doFetch(APPLE_REVOKE_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: cfg.clientId, client_secret: appleClientSecret(cfg), token, token_type_hint: hint }).toString(),
    });
    if (!res.ok) return { ok: false, error: `Apple respondió ${res.status}: ${(await res.text().catch(() => "")).slice(0, 200)}` };
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * Revoca en Apple los tokens del usuario (refresh primero; si no hay, el de acceso) y borra la fila. Si falla (Apple o
 * falta la clave), la fila queda marcada como pendiente y la tarea diaria la reintenta (retryAppleRevocations); la
 * baja sigue adelante. Nunca lanza. «none» = el usuario no entró con Apple (o no tenemos sus tokens).
 */
export async function revokeAppleTokens(
  userId: string,
  deps: { fetch?: typeof fetch; config?: AppleConfig | null } = {},
): Promise<"revoked" | "none" | "no-config" | "failed"> {
  const admin = createAdminClient();
  const { data, error } = await admin.from("apple_tokens").select("id, refresh_token, access_token, revoke_attempts").eq("user_id", userId).maybeSingle();
  if (error) {
    reportError("apple: leer tokens", error, { userId });
    return "failed";
  }
  if (!data) return "none";
  const cfg = deps.config === undefined ? appleConfig() : deps.config;
  const r = cfg ? await revokeRow(data, cfg, deps.fetch ?? fetch) : ({ ok: false, error: "Falta APPLE_PRIVATE_KEY" } as const);
  if (r.ok) {
    const { error: delError } = await admin.from("apple_tokens").delete().eq("id", data.id);
    if (delError) reportError("apple: borrar tokens ya revocados", delError, { userId, row: data.id });
    return "revoked";
  }
  reportError("apple: revocar (queda pendiente)", new Error(r.error), { userId });
  // LEG-09: la tarea diaria solo reintenta las filas marcadas. Si no se puede marcar, se avisa como fallo aparte (sin
  // la marca, la revocación se perdería en silencio).
  const { error: markError } = await admin.from("apple_tokens").update({ revoke_pending_at: new Date().toISOString(), revoke_attempts: (data.revoke_attempts ?? 0) + 1, revoke_error: r.error.slice(0, 300) }).eq("id", data.id);
  if (markError) reportError("apple: NO se pudo dejar pendiente la revocación (revisar a mano)", markError, { userId, row: data.id });
  return cfg ? "failed" : "no-config";
}

/** Tarea diaria: reintenta las revocaciones de Apple que quedaron pendientes. */
export async function retryAppleRevocations(deps: { fetch?: typeof fetch; config?: AppleConfig | null } = {}): Promise<{ pending: number; revoked: number; errors: number }> {
  const admin = createAdminClient();
  const { data, error } = await admin.from("apple_tokens").select("id, refresh_token, access_token, revoke_attempts").not("revoke_pending_at", "is", null).order("revoke_pending_at").limit(200);
  if (error) {
    reportError("apple: leer pendientes", error);
    return { pending: 0, revoked: 0, errors: 1 };
  }
  const cfg = deps.config === undefined ? appleConfig() : deps.config;
  if (!cfg || !data?.length) return { pending: data?.length ?? 0, revoked: 0, errors: data?.length && !cfg ? 1 : 0 };
  let revoked = 0;
  let errors = 0;
  for (const row of data) {
    const r = await revokeRow(row, cfg, deps.fetch ?? fetch);
    if (r.ok) {
      await admin.from("apple_tokens").delete().eq("id", row.id);
      revoked++;
    } else {
      errors++;
      await admin.from("apple_tokens").update({ revoke_attempts: (row.revoke_attempts ?? 0) + 1, revoke_error: r.error.slice(0, 300) }).eq("id", row.id);
    }
  }
  return { pending: data.length, revoked, errors };
}
