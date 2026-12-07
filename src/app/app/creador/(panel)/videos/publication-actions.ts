"use server";
import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { dbErrorMessage, reportError } from "@/lib/db";
import { platformLabel } from "@/lib/platforms";
import { parseAnyVideoUrl, parseVideoUrl } from "@/lib/scraping/urls";
import { postKindMismatch } from "@/lib/video-links";
import { isProductPlatform } from "@/lib/platforms";
import { publicationCheckBlocked } from "@/lib/publication-review";
import { checkPastedLink } from "@/lib/video-link-author";

/**
 * Paso 2 del flujo de borrador (#291): con el borrador aprobado, el creador publica en su red y pega el enlace.
 * El enlace tiene que ser de un vídeo de la red con la que participa (#290) y, si lleva el usuario, el de su cuenta
 * vinculada; la clave normalizada (video_key) impide usar el mismo vídeo dos veces (#37). Lo vuelve a comprobar
 * submit_publication en SQL, que además no deja pegar otro enlace mientras el anterior se comprueba o está en revisión
 * manual (#327). La verificación (Apify) se lanza después de responder, con el límite por vídeo de las comprobaciones
 * (si se pasa, la hace la tarea programada); si no se puede comprobar todo, queda para revisión manual de la
 * organización o del admin, que recibe un aviso (verifyPublication, #326).
 */
export async function submitPublication(input: { video_id: string; url: string }): Promise<{ ok: boolean; error?: string; info?: string }> {
  const s = await requireRole("creator");
  const p = z.object({ video_id: z.string().uuid(), url: z.string().trim().min(10).max(400) }).safeParse(input);
  if (!p.success) return { ok: false, error: "Pega el enlace completo del vídeo publicado." };
  const { expandShortVideoUrl } = await import("@/lib/scraping/short-links");
  const admin = createAdminClient();
  const { data: v } = await admin.from("campaign_videos").select("application_id").eq("id", p.data.video_id).eq("creator_id", s.userId).maybeSingle();
  if (!v) return { ok: false, error: "Vídeo no encontrado." };
  const { data: app } = v.application_id ? await admin.from("campaign_applications").select("platform, format, account_handle").eq("id", v.application_id).maybeSingle() : { data: null };
  // La forma habitual o cualquier otra que sepamos leer, siempre con su clave (M6: lo que no se sabe leer se rechaza).
  const expanded = await expandShortVideoUrl(p.data.url);
  const link = app && isProductPlatform(app.platform) ? parseAnyVideoUrl(expanded, app.platform) : parseVideoUrl(expanded);
  if (!link.ok) return { ok: false, error: link.error };
  if (app && link.platform !== app.platform) {
    return { ok: false, error: `En esta campaña participas con ${platformLabel(app.platform)}: el enlace tiene que ser de un vídeo de ${platformLabel(app.platform)}.` };
  }
  // Formato de su propuesta (A7, 06/12/2026): fotos o vídeo, cuando el enlace lo dice. register_publication lo vuelve a comprobar.
  const wrongKind = postKindMismatch(link.kind, app?.format);
  if (wrongKind) return { ok: false, error: wrongKind };
  // De su cuenta, por el id del autor, al pegarlo (A7/AD2); si no se puede leer, se acepta y lo comprueba la verificación.
  const pasted = await checkPastedLink(s.userId, { platform: link.platform, url: link.url, handle: link.handle }, app?.account_handle ?? null);
  if (!pasted.ok) return { ok: false, error: pasted.error };
  const { data, error } = await admin.rpc("submit_publication", {
    p_creator: s.userId,
    p_video: p.data.video_id,
    p_url: pasted.url,
    p_platform: link.platform,
    p_external_id: link.key?.split(":")[1] ?? null,
    p_video_key: link.key ?? undefined,
    p_handle: pasted.handle,
  });
  if (error) return { ok: false, error: dbErrorMessage(error) };
  after(async () => {
    try {
      if (await publicationCheckBlocked(p.data.video_id)) return;
      const { verifyPublication } = await import("@/lib/views");
      await verifyPublication(p.data.video_id);
    } catch (e) {
      reportError("submitPublication: verificación", e, { video: p.data.video_id });
    }
  });
  revalidatePath("/app/creador/videos");
  revalidatePath("/app/artista", "layout");
  const late = (data as { late?: boolean } | null)?.late;
  return { ok: true, info: `Enlace enviado. Lo comprobamos en unos minutos y te avisamos por email.${late ? " Ojo: el plazo para publicar ya había pasado." : ""}` };
}
