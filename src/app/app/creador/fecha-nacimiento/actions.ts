"use server";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { logActivity } from "@/lib/db";
import { birthDateSchema, firstIssue } from "@/lib/creator/validation";
import { fail, ok, type ActionResult } from "@/lib/creator/result";
import { toUserError } from "@/lib/creator/server";

/**
 * Guarda la fecha de nacimiento que faltaba (C3 de la auditoría de Joan): solo si no tenía ninguna (cambiarla es cosa
 * de Cuenta) y con 18 años o más, la misma regla que el alta.
 */
export async function saveBirthDate(value: string): Promise<ActionResult> {
  const s = await requireRole("creator");
  if (s.viewingAs) return fail("Estás en modo vista (solo lectura).");
  const p = birthDateSchema.safeParse(value);
  if (!p.success) return fail(firstIssue(p.error).error);
  const { data, error } = await createAdminClient().from("creators").update({ birth_date: p.data }).eq("user_id", s.userId).is("birth_date", null).select("user_id");
  if (error) return fail(toUserError(error, "saveBirthDate"));
  if (data?.length) await logActivity(s.userId, "auth.age_confirmed", "profile", s.userId, { source: "panel", via: "birth_date" });
  revalidatePath("/app/creador", "layout");
  return ok();
}
