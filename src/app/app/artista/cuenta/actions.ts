"use server";
import { requireRole } from "@/lib/auth";
import { clearSessionCookies, reauthenticate } from "@/lib/reauth";
import { createClient } from "@/lib/supabase/server";
import { fail, ok, type ActionResult } from "@/lib/creator/result";

/**
 * Borrar la cuenta de una persona de artista o sello (App Store 5.1.1(v)). Pide escribir BORRAR y la contraseña (o
 * haber entrado hace poco, si entra sin contraseña). La organización y su dinero se conservan: ver removeArtistAccount.
 */
export async function deleteMyArtistAccount(input: { confirm: string; password?: string }): Promise<ActionResult> {
  const s = await requireRole("artist");
  if (String(input.confirm ?? "").trim().toUpperCase() !== "BORRAR") return fail("Escribe BORRAR para confirmar.");
  const reauthError = await reauthenticate(s, typeof input.password === "string" ? input.password.slice(0, 200) : undefined);
  if (reauthError) return fail(reauthError);
  const { removeArtistAccount } = await import("@/lib/account-deletion");
  const r = await removeArtistAccount(s.userId, s.userId, "Baja solicitada por la persona");
  if (!r.ok) return fail(r.error ?? "No se ha podido borrar la cuenta. Escríbenos a hola@viralizamos.es.");
  const supabase = await createClient();
  await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
  await clearSessionCookies();
  return ok();
}
