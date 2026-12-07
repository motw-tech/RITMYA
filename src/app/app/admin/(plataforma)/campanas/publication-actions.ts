"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { permissionError } from "@/lib/admin-permissions";
import { clearAuthorMismatch, decidePublication, recheckPublication, recordManualViews, restorePublication, type PublicationDecision } from "@/lib/publication-review";
import { releaseApprovedVideo } from "@/lib/campaign-flow";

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

/** «No es otra cuenta»: libera el dinero retenido por un falso positivo de autor. Mueve dinero: «Mover dinero». */
export async function clearAuthorMismatchAdmin(input: { video_id: string; note: string }): Promise<{ ok: boolean; error?: string; info?: string }> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "money.adjust");
  if (denied) return { ok: false, error: denied };
  return clearAuthorMismatch(s.userId, input);
}

/**
 * «Liberar compromiso» (#F2): un vídeo aprobado que no se ha pagado ni verificado y que no se va a publicar pasa a
 * rechazado con el motivo; deja de estar comprometido en la bolsa y en el saldo y se libera su reserva de bonus. No
 * mueve dinero. Avisa al creador y a la organización.
 */
export async function releaseVideoCommitmentAdmin(input: { video_id: string; campaign_id: string; reason: string }): Promise<{ ok: boolean; error?: string; info?: string }> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "platform.manage");
  if (denied) return { ok: false, error: denied };
  const p = z.object({ video_id: z.string().uuid(), campaign_id: z.string().uuid(), reason: z.string().trim().min(5, "Escribe el motivo (mínimo 5 caracteres): lo verán el creador y la organización.").max(500) }).safeParse(input);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Datos no válidos." };
  const r = await releaseApprovedVideo(s.userId, p.data.video_id, p.data.reason);
  if (r.ok) {
    revalidatePath(`/app/admin/campanas/${p.data.campaign_id}`);
    revalidatePath("/app/artista", "layout");
    revalidatePath("/app/creador", "layout");
  }
  return r;
}
