"use server";
import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { dbErrorMessage, reportError } from "@/lib/db";
import { parseVideoLink } from "@/lib/video-links";

/**
 * Paso 2 del flujo de borrador (#291): con el borrador aprobado, el creador publica en su red y pega el enlace.
 * La verificación (Apify) se lanza después de responder; si no se puede comprobar todo, queda para revisión
 * manual de la organización o del admin.
 */
export async function submitPublication(input: { video_id: string; url: string }): Promise<{ ok: boolean; error?: string; info?: string }> {
  const s = await requireRole("creator");
  const p = z.object({ video_id: z.string().uuid(), url: z.string().trim().min(10).max(400) }).safeParse(input);
  if (!p.success) return { ok: false, error: "Pega el enlace completo del vídeo publicado." };
  const link = parseVideoLink(p.data.url);
  if (!link) return { ok: false, error: "Ese enlace no parece un vídeo de TikTok, Instagram o YouTube. Copia el enlace del vídeo (no el de tu perfil)." };
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("submit_publication", { p_creator: s.userId, p_video: p.data.video_id, p_url: link.url, p_platform: link.platform, p_external_id: link.externalId });
  if (error) return { ok: false, error: dbErrorMessage(error) };
  after(async () => {
    try {
      const { verifyPublication, notifyPublicationForReview } = await import("@/lib/views");
      const r = await verifyPublication(p.data.video_id);
      if (r.result === "review") await notifyPublicationForReview(p.data.video_id, r.notes);
    } catch (e) {
      reportError("submitPublication: verificación", e, { video: p.data.video_id });
    }
  });
  revalidatePath("/app/creador/videos");
  revalidatePath("/app/artista", "layout");
  const late = (data as { late?: boolean } | null)?.late;
  return { ok: true, info: `Enlace enviado. Lo comprobamos en unos minutos y te avisamos por email.${late ? " Ojo: el plazo para publicar ya había pasado." : ""}` };
}
