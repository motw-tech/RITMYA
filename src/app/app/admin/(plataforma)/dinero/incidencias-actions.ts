"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { dbErrorMessage } from "@/lib/db";
import { hasPermission, permissionError } from "@/lib/admin-permissions";

/**
 * Incidencias de la pasarela (#309): pagos con importe distinto, pedidos desconocidos, devoluciones y contracargos.
 * El saldo no se toca solo; quien lo revisa (y hace el ajuste o la devolución que toque) la marca como resuelta con
 * una nota. Exige el permiso «Pagar cobros» o «Mover dinero».
 */
export async function resolvePaymentIncident(input: { id: string; note: string }): Promise<{ ok: boolean; error?: string; info?: string }> {
  const s = await requireRole("admin");
  // Con «Pagar cobros» o «Mover dinero»: quien hace el ajuste o la devolución también puede cerrarla.
  if (!hasPermission(s.profile, "money.adjust")) {
    const denied = permissionError(s.profile, "money.pay");
    if (denied) return { ok: false, error: denied };
  }
  const p = z.object({ id: z.string().uuid(), note: z.string().trim().min(3, "Explica qué se ha hecho.").max(500) }).safeParse(input);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Datos no válidos." };
  const { error } = await createAdminClient().rpc("resolve_payment_incident", { p_incident: p.data.id, p_actor: s.userId, p_note: p.data.note });
  if (error) return { ok: false, error: dbErrorMessage(error) };
  revalidatePath("/app/admin/dinero");
  return { ok: true, info: "Incidencia resuelta." };
}
