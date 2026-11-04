import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Marca de «sesión abierta con un enlace de recuperación» (#306): `userId.caducidad.firma` con HMAC-SHA256.
 * La deja verifyEmailLink al gastar un enlace de tipo recovery; /auth/nueva-contrasena y setNewPassword la exigen.
 * Solo vale para esa cuenta y durante RECOVERY_TTL_SECONDS. Sin dependencias de Next, para poder probarlo.
 */
export const RECOVERY_TTL_SECONDS = 30 * 60;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const sign = (secret: string, payload: string) => createHmac("sha256", secret).update(`vz-recovery:${payload}`).digest("base64url");

export function signRecoveryWith(secret: string, userId: string, now = Date.now()): string {
  const exp = Math.floor(now / 1000) + RECOVERY_TTL_SECONDS;
  const payload = `${userId.toLowerCase()}.${exp}`;
  return `${payload}.${sign(secret, payload)}`;
}

/** ¿La marca es válida, de esta cuenta y sin caducar? */
export function readRecoveryWith(secret: string, value: string | undefined, userId: string, now = Date.now()): boolean {
  if (!value) return false;
  const parts = value.split(".");
  if (parts.length !== 3) return false;
  const [u, expRaw, sig] = parts;
  if (!UUID.test(u) || !/^\d{1,12}$/.test(expRaw)) return false;
  const x = Buffer.from(sig);
  const y = Buffer.from(sign(secret, `${u}.${expRaw}`));
  if (x.length !== y.length || !timingSafeEqual(x, y)) return false;
  if (Number(expRaw) * 1000 < now) return false;
  return u === userId.toLowerCase();
}

/**
 * ¿La sesión recién abierta con `code` (PKCE) viene de un enlace de recuperación? supabase-js devuelve
 * `redirectType: "recovery"` cuando el código lo pidió resetPasswordForEmail, y GoTrue anota el método «recovery» en
 * el `amr` del token. Basta con cualquiera de los dos.
 */
export function isRecoverySession(redirectType: string | null | undefined, accessToken: string | null | undefined): boolean {
  if (redirectType === "recovery") return true;
  const payload = accessToken?.split(".")[1];
  if (!payload) return false;
  try {
    const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { amr?: { method?: string }[] };
    return Array.isArray(claims.amr) && claims.amr.some((a) => a?.method === "recovery");
  } catch {
    return false;
  }
}
