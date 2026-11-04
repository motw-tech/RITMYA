import "server-only";
import { cookies } from "next/headers";
import { readRecoveryWith, RECOVERY_TTL_SECONDS, signRecoveryWith } from "./recovery-sign";

/**
 * Cookie httpOnly de un solo uso que acredita que la sesión se abrió con un enlace de recuperación (#306).
 * Secreto: VIEW_AS_SECRET o, si no existe, la service role key de Supabase (igual que el modo vista).
 */
const RECOVERY_COOKIE = "vz_recovery";

function secret(): string {
  const s = process.env.VIEW_AS_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!s) throw new Error("Falta VIEW_AS_SECRET o SUPABASE_SERVICE_ROLE_KEY para firmar la marca de recuperación");
  return s;
}

/** Tras gastar un enlace de recuperación (Server Action). */
export async function markRecovery(userId: string): Promise<void> {
  (await cookies()).set(RECOVERY_COOKIE, signRecoveryWith(secret(), userId), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/auth",
    maxAge: RECOVERY_TTL_SECONDS,
  });
}

/** ¿Esta sesión viene de un enlace de recuperación de esta cuenta, todavía vigente? */
export async function hasRecovery(userId: string): Promise<boolean> {
  try {
    return readRecoveryWith(secret(), (await cookies()).get(RECOVERY_COOKIE)?.value, userId);
  } catch {
    return false;
  }
}

/** Se gasta al fijar la contraseña nueva (Server Action). */
export async function clearRecovery(): Promise<void> {
  (await cookies()).set(RECOVERY_COOKIE, "", { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/auth", maxAge: 0 });
}
