import "server-only";
import { headers } from "next/headers";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Límite de intentos propio para las acciones de acceso. Las server actions llaman a Supabase desde el servidor,
 * así que los límites por IP de Supabase verían la IP de Vercel: aquí contamos por IP real del cliente y por cuenta.
 * Contadores en la tabla auth_rate_limits (función atómica auth_rate_limit_hit); si la BD no responde,
 * se usa un contador en memoria de la instancia (mejor que nada).
 */

export const LIMITS = {
  /** Intentos de login por IP. */
  loginIp: { max: 30, window: 15 * 60 },
  /** Fallos de contraseña por cuenta (se borra al acertar). */
  loginEmail: { max: 5, window: 15 * 60 },
  /** Correos (enlace, recuperación, reenvío de confirmación) por cuenta y por IP. */
  mailEmail: { max: 5, window: 60 * 60 },
  mailIp: { max: 15, window: 60 * 60 },
  /** Altas por IP. */
  signupIp: { max: 10, window: 60 * 60 },
  /** Comprobaciones de la contraseña actual (cambio de contraseña/email, borrar cuenta) por usuario. */
  reauthUser: { max: 5, window: 15 * 60 },
  /** Códigos de verificación en dos pasos por usuario. */
  mfaUser: { max: 8, window: 15 * 60 },
} as const;

export type Limit = { max: number; window: number };

export const RATE_LIMITED = "Demasiados intentos. Espera unos minutos y vuelve a intentarlo.";

/** IP del cliente: en Vercel la primera de x-forwarded-for (la añade su proxy); en local, x-real-ip o "local". */
export async function clientIp(): Promise<string> {
  const h = await headers();
  const fwd = h.get("x-forwarded-for")?.split(",")[0]?.trim();
  const ip = fwd || h.get("x-real-ip")?.trim() || "local";
  return ip.slice(0, 64);
}

const memory = new Map<string, { start: number; hits: number }>();

function memoryHit(key: string, l: Limit, count: boolean): boolean {
  const now = Date.now();
  const cur = memory.get(key);
  const fresh = !cur || now - cur.start > l.window * 1000;
  if (!count) return fresh ? true : cur.hits < l.max;
  const next = fresh ? { start: now, hits: 1 } : { start: cur.start, hits: cur.hits + 1 };
  memory.set(key, next);
  if (memory.size > 5000) for (const [k, v] of memory) if (now - v.start > 2 * 86400_000) memory.delete(k);
  return next.hits <= l.max;
}

async function call(key: string, l: Limit, count: boolean): Promise<boolean> {
  try {
    const { data, error } = await createAdminClient().rpc("auth_rate_limit_hit", { p_key: key, p_max: l.max, p_window_seconds: l.window, p_count: count });
    if (error) throw error;
    return data === true;
  } catch (e) {
    console.error("[rate-limit] sin BD, uso memoria:", e instanceof Error ? e.message : e);
    return memoryHit(key, l, count);
  }
}

/** Suma un intento y dice si está permitido. */
export const hitLimit = (key: string, l: Limit) => call(key, l, true);
/** Dice si queda margen para otro intento, sin sumar. */
export const underLimit = (key: string, l: Limit) => call(key, l, false);

export async function clearLimit(key: string) {
  memory.delete(key);
  try {
    await createAdminClient().rpc("auth_rate_limit_clear", { p_key: key });
  } catch {
    // no pasa nada: caduca solo
  }
}

/** Suma un intento en todas las claves y devuelve false si alguna se ha pasado. */
export async function hitAll(entries: [string, Limit][]): Promise<boolean> {
  const res = await Promise.all(entries.map(([k, l]) => hitLimit(k, l)));
  return res.every(Boolean);
}

export const emailKey = (scope: string, email: string) => `${scope}:email:${email.trim().toLowerCase()}`;
export const ipKey = (scope: string, ip: string) => `${scope}:ip:${ip}`;
