"use server";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { permissionError } from "@/lib/admin-permissions";
import { decidePublication, recheckPublication, recordManualViews, restorePublication, type PublicationDecision } from "@/lib/publication-review";

/**
 * Acciones del admin sobre la publicación y las views de un vídeo aprobado (#291, #146). Verificar como correcta
 * puede pagar el vídeo (pay_on = 'publication') y las views manuales deciden el bonus: exigen «Mover dinero» (#315).
 */

export async function decidePublicationAdmin(input: PublicationDecision): Promise<{ ok: boolean; error?: string; info?: string }> {
  const s = await requireRole("admin");
  const deniedManage = permissionError(s.profile, "platform.manage");
  if (deniedManage) return { ok: false, error: deniedManage };
  if (input?.ok) {
    const denied = permissionError(s.profile, "money.adjust");
    if (denied) return { ok: false, error: denied };
  }
  return decidePublication("admin", s.userId, input);
}

export async function recheckPublicationAdmin(videoId: string): Promise<{ ok: boolean; error?: string; info?: string }> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "platform.manage");
  if (denied) return { ok: false, error: denied };
  if (!z.string().uuid().safeParse(videoId).success) return { ok: false, error: "Vídeo no válido." };
  return recheckPublication(videoId);
}

export async function recordViewsAdmin(input: { video_id: string; views: number | null; removed?: boolean }): Promise<{ ok: boolean; error?: string; info?: string }> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "money.adjust");
  if (denied) return { ok: false, error: denied };
  return recordManualViews(s.userId, input);
}

/** «Restaurar publicación»: un vídeo marcado como retirado por error vuelve a verificado (puede reabrir el bonus). */
export async function restorePublicationAdmin(input: { video_id: string; note: string }): Promise<{ ok: boolean; error?: string; info?: string }> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "money.adjust");
  if (denied) return { ok: false, error: denied };
  return restorePublication(s.userId, input);
}
