import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * «Vas a entrar como m***@dominio.com» en /auth/confirmar. El valor `cuenta` del enlace solo se enseña si va firmado
 * (parámetro `cf`): así nadie puede fabricar un enlace con su propio token y otra cuenta en el texto.
 * `cf` = `id.firma`, donde `id` identifica la cuenta sin revelar el email (HMAC del email) y la firma ata
 * token + texto enmascarado + id. Con `id` la página sabe si la sesión abierta en el navegador es de otra cuenta.
 * Secreto: VIEW_AS_SECRET o, si no existe, la service role key (como el modo vista y la marca de recuperación).
 * Sin dependencias de Next, para poder probarlo.
 */

export function accountHintSecret(): string {
  const s = process.env.VIEW_AS_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!s) throw new Error("Falta VIEW_AS_SECRET o SUPABASE_SERVICE_ROLE_KEY para firmar los enlaces de acceso");
  return s;
}

/** "marco@majotek.com" → "m***@majotek.com" (para enseñar con qué cuenta se va a entrar sin mostrar el email entero). */
export function maskEmail(email: string): string {
  const [user, domain] = email.split("@");
  if (!domain) return "";
  return `${user.slice(0, 1)}***@${domain}`;
}

const MASKED = /^[^\s<>"]{1,4}\*\*\*@[a-z0-9.-]{3,200}$/i;

/** Identificador de la cuenta (no reversible sin el secreto) a partir de su email. */
export function accountIdWith(secret: string, email: string): string {
  return createHmac("sha256", secret).update(`vz-account-id:${email.trim().toLowerCase()}`).digest("base64url").slice(0, 22);
}

const sign = (secret: string, tokenHash: string, masked: string, id: string) => createHmac("sha256", secret).update(`vz-account:${tokenHash}:${masked}:${id}`).digest("base64url");

/** Parámetros `cuenta` y `cf` para el enlace de este token y esta cuenta. */
export function signAccountHintWith(secret: string, tokenHash: string, email: string): { cuenta: string; cf: string } {
  const cuenta = maskEmail(email);
  const id = accountIdWith(secret, email);
  return { cuenta, cf: `${id}.${sign(secret, tokenHash, cuenta, id)}` };
}

/** Si la firma es válida para este token, el texto enmascarado y el id de la cuenta; si no, null (no se enseña nada). */
export function readAccountHintWith(secret: string, tokenHash: string | undefined, cuenta: string | undefined, cf: string | undefined): { masked: string; id: string } | null {
  if (!tokenHash || !cuenta || !cf || !MASKED.test(cuenta)) return null;
  const parts = cf.split(".");
  if (parts.length !== 2) return null;
  const [id, sig] = parts;
  if (!/^[A-Za-z0-9_-]{22}$/.test(id)) return null;
  const x = Buffer.from(sig);
  const y = Buffer.from(sign(secret, tokenHash, cuenta, id));
  if (x.length !== y.length || !timingSafeEqual(x, y)) return null;
  return { masked: cuenta, id };
}
