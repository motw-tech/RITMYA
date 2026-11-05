"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { dbErrorMessage } from "@/lib/db";
import { permissionError } from "@/lib/admin-permissions";

/**
 * Conciliación: una comisión de referido viva cuyo movimiento de origen se canceló (estaba en un cobro o pagada) se
 * compensa con un ajuste a mano; después se marca como resuelta con una nota para que no salga cada día
 * (resolve_referral_orphan, queda en Actividad). Exige «Mover dinero».
 */
export async function resolveReferralOrphan(input: { id: string; note: string }): Promise<{ ok: boolean; error?: string; info?: string }> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "money.adjust");
  if (denied) return { ok: false, error: denied };
  const p = z.object({ id: z.string().uuid(), note: z.string().trim().min(3, "Explica cómo se ha compensado.").max(500) }).safeParse(input);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Datos no válidos." };
  const { error } = await createAdminClient().rpc("resolve_referral_orphan", { p_earning: p.data.id, p_actor: s.userId, p_note: p.data.note });
  if (error) return { ok: false, error: dbErrorMessage(error) };
  revalidatePath("/app/admin/dinero");
  return { ok: true, info: "Marcada como resuelta." };
}
