import { createHmac, timingSafeEqual } from "node:crypto";

/** Firma y lectura del valor de la cookie del modo vista (sin dependencias de Next, para poder probarlo). */
export const VIEW_AS_TTL_SECONDS = 2 * 60 * 60;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const sign = (secret: string, payload: string) => createHmac("sha256", secret).update(`vz-view-as:${payload}`).digest("base64url");

export function signViewAsWith(secret: string, adminId: string, targetId: string, now = Date.now()): string {
  const exp = Math.floor(now / 1000) + VIEW_AS_TTL_SECONDS;
  const payload = `${adminId}.${targetId}.${exp}`;
  return `${payload}.${sign(secret, payload)}`;
}

export function readViewAsWith(secret: string, value: string | undefined, adminId: string, now = Date.now()): string | null {
  if (!value) return null;
  const parts = value.split(".");
  if (parts.length !== 4) return null;
  const [a, t, expRaw, sig] = parts;
  if (!UUID.test(a) || !UUID.test(t) || !/^\d{1,12}$/.test(expRaw)) return null;
  const x = Buffer.from(sig);
  const y = Buffer.from(sign(secret, `${a}.${t}.${expRaw}`));
  if (x.length !== y.length || !timingSafeEqual(x, y)) return null;
  if (Number(expRaw) * 1000 < now) return null;
  if (a.toLowerCase() !== adminId.toLowerCase() || t.toLowerCase() === adminId.toLowerCase()) return null;
  return t.toLowerCase();
}
