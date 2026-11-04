import "server-only";
import { readViewAsWith, signViewAsWith, VIEW_AS_TTL_SECONDS } from "./view-as-sign";

/**
 * Cookie del modo "ver como": `adminId.targetId.caducidad.firma` con HMAC-SHA256.
 * Solo vale para el admin que la creó, caduca sola y no se puede fabricar ni manipular desde el navegador.
 * Secreto: VIEW_AS_SECRET (recomendado) o, si no existe, la service role key de Supabase.
 */
export const VIEW_AS_COOKIE = "vz_view_as";

function secret(): string {
  const s = process.env.VIEW_AS_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!s) throw new Error("Falta VIEW_AS_SECRET o SUPABASE_SERVICE_ROLE_KEY para firmar el modo vista");
  return s;
}

export const signViewAs = (adminId: string, targetId: string) => signViewAsWith(secret(), adminId, targetId);

/** Devuelve el id observado si la cookie es válida, es de este admin y no ha caducado; si no, null. */
export function readViewAs(value: string | undefined, adminId: string): string | null {
  try {
    return readViewAsWith(secret(), value, adminId);
  } catch {
    return null;
  }
}

export const viewAsCookieOptions = {
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
  path: "/",
  maxAge: VIEW_AS_TTL_SECONDS,
};
