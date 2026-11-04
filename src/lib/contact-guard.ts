/**
 * Antispam del formulario de contacto, sin dependencias de Next ni de la base de datos (#365): token firmado con la
 * hora de inicio, tiempo mínimo de relleno, límite de envíos y hash de la IP truncada. Lo usa
 * src/app/(site)/contacto/actions.ts.
 */
import { createHash, createHmac, timingSafeEqual } from "node:crypto";

/** Ventana y máximos del límite de envíos (por IP truncada y por email). */
export const CONTACT_WINDOW_MIN = 60;
export const CONTACT_MAX_PER_IP = 3;
export const CONTACT_MAX_PER_EMAIL = 3;
/** Tiempo mínimo entre que se empieza a rellenar el formulario y se envía (los bots lo envían al instante). */
export const CONTACT_MIN_FILL_MS = 3000;
export const CONTACT_MAX_TOKEN_AGE_MS = 6 * 3600 * 1000;

const sign = (secret: string, ts: string) => createHmac("sha256", secret).update(`contacto:${ts}`).digest("base64url");

/** Token `hora.firma` con la hora a la que se empieza a rellenar el formulario. */
export function signContactToken(secret: string, now = Date.now()): string {
  const ts = String(now);
  return `${ts}.${sign(secret, ts)}`;
}

/** Milisegundos desde que se emitió el token, o null si falta, está mal formado o la firma no cuadra. */
export function contactTokenAge(secret: string, token: string | undefined, now = Date.now()): number | null {
  if (!token) return null;
  const [ts, mac] = token.split(".");
  if (!ts || !mac || !/^\d{13}$/.test(ts)) return null;
  const expected = Buffer.from(sign(secret, ts));
  const got = Buffer.from(mac);
  if (expected.length !== got.length || !timingSafeEqual(expected, got)) return null;
  return now - Number(ts);
}

/**
 * Qué hacer con un envío según la edad del token: `invalid` (sin token válido o caducado: se pide recargar),
 * `bot` (enviado en menos del tiempo mínimo: se descarta sin avisar) u `ok`.
 */
export function tokenVerdict(age: number | null): "invalid" | "bot" | "ok" {
  if (age == null || age > CONTACT_MAX_TOKEN_AGE_MS) return "invalid";
  if (age < CONTACT_MIN_FILL_MS) return "bot";
  return "ok";
}

/** ¿Se ha pasado del límite de mensajes en la ventana? (por email o por IP). */
export const overContactLimit = (byEmail: number, byIp: number) => byEmail >= CONTACT_MAX_PER_EMAIL || byIp >= CONTACT_MAX_PER_IP;

/** IP del visitante truncada (/24 en IPv4, /48 en IPv6) y con hash: sirve para limitar sin guardar la IP. */
export function contactIpHash(secret: string, ip: string): string | null {
  const v = ip.trim();
  if (!v) return null;
  const truncated = v.includes(":") ? v.split(":").slice(0, 3).join(":") : v.split(".").slice(0, 3).join(".");
  return createHash("sha256").update(`${secret}:${truncated}`).digest("hex").slice(0, 32);
}
