"use server";
import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { siteUrl } from "@/lib/env";
import { platformLabel } from "@/lib/platforms";
import { allowed, creatorCannot, creatorDisplayName, notifyLater, removeUpload, toUserError, verifyUpload } from "@/lib/creator/server";
import { fail, ok, type ActionResult } from "@/lib/creator/result";
import { reportError } from "@/lib/db";

/**
 * Sube el BORRADOR de un vídeo a una campaña (#291, #37, #31, #290): siempre el archivo sin publicar; el enlace se
 * pega cuando lo aprueban (submitPublication, con las comprobaciones de red y cuenta vinculada). El archivo se
 * comprueba en Storage (tipo y tamaño) y se borra si la acción falla (#104). Máximo de vídeos, bolsa y re-subida:
 * en la función submit_video.
 */
export async function submitVideo(input: { campaign_id: string; file_path?: string; caption?: string; resubmit_of?: string }): Promise<ActionResult> {
  const s = await requireRole("creator");
  const p = z
    .object({
      campaign_id: z.uuid(),
      file_path: z.string().max(300).optional(),
      caption: z.string().trim().max(500, "El comentario admite 500 caracteres.").optional(),
      resubmit_of: z.uuid().optional(),
    })
    .safeParse(input);
  const path = input.file_path || undefined;
  const failAndClean = async (error: string) => {
    if (path) await removeUpload("video", s.userId, path);
    return fail(error);
  };
  if (!p.success) return failAndClean(p.error.issues[0]?.message ?? "Revisa los datos del vídeo.");
  if (!p.data.file_path) return fail("Sube el archivo del vídeo sin publicar: el enlace lo pegarás cuando aprueben el borrador.");
  const blocked = await creatorCannot(s.userId, "campaigns");
  if (blocked) return failAndClean(blocked);

  const admin = createAdminClient();
  const [{ data: app }, { data: accounts }] = await Promise.all([
    admin.from("campaign_applications").select("platform, status").eq("campaign_id", p.data.campaign_id).eq("creator_id", s.userId).maybeSingle(),
    admin.from("creator_accounts").select("platform, link_status").eq("creator_id", s.userId).eq("link_status", "linked"),
  ]);
  if (!app || app.status !== "accepted") return failAndClean("Solo puedes subir vídeos a campañas en las que estás dentro.");
  const linked = (accounts ?? []).find((a) => a.platform === app.platform);
  if (!linked) return failAndClean(`Primero vincula tu cuenta de ${platformLabel(app.platform)} en Cuentas vinculadas: solo pagamos vídeos de cuentas demostradas como tuyas.`);

  if (path) {
    const bad = await verifyUpload("video", s.userId, path);
    if (bad) return fail(bad);
  }

  const { error } = await admin.rpc("submit_video", { p_creator: s.userId, p_campaign: p.data.campaign_id, p_video_url: null, p_video_key: null, p_file_path: path ?? null, p_caption: p.data.caption || null, p_resubmit_of: p.data.resubmit_of ?? null });
  if (error) return failAndClean(toUserError(error, "submitVideo"));

  notifyLater("submitVideo", async () => {
    // Como mucho un correo por creador y campaña cada 10 minutos, aunque suba varios vídeos seguidos (#101). El aviso
    // del panel sale siempre, y la nueva versión tras «pedir cambios» no se limita (es la respuesta que espera el artista).
    const email = !!p.data.resubmit_of || (await allowed("videoMail", `${p.data.campaign_id}:${s.userId}`));
    const { data: c } = await admin.from("campaigns").select("id, name, org_id").eq("id", p.data.campaign_id).maybeSingle();
    if (!c) return;
    const name = await creatorDisplayName(s.userId, s.profile.full_name);
    const { notifyOrg } = await import("@/lib/campaign-flow");
    await notifyOrg(c.org_id, `Nuevo vídeo en ${c.name}`, `${name} ha subido ${p.data.resubmit_of ? "una nueva versión de su borrador" : "el borrador de un vídeo"} a «${c.name}». Revísalo desde tu panel.`, `${siteUrl()}/app/artista/campanas/${c.id}`, { wait: true, email, onlyVideoReviewers: true });
  });
  revalidatePath("/app/creador/videos");
  revalidatePath(`/app/creador/campanas/${p.data.campaign_id}`);
  revalidatePath("/app/artista", "layout");
  return ok();
}

/**
 * Envío de un vídeo con su enlace (reunión del 07/11/2026: sin borrador ni aprobación). submit_video_link crea el vídeo,
 * lo acepta al precio pactado (con las comprobaciones de bolsa y saldo) y deja la publicación pendiente de verificar
 * con las mismas comprobaciones que submitPublication (red, cuenta vinculada, enlace repetido). La verificación (Apify)
 * se lanza después de responder; si no se puede comprobar todo, queda para revisión manual.
 */
export async function submitVideoLink(input: { campaign_id: string; url: string }): Promise<{ ok: boolean; error?: string; info?: string }> {
  const s = await requireRole("creator");
  const p = z.object({ campaign_id: z.uuid(), url: z.string().trim().min(10).max(400) }).safeParse(input);
  if (!p.success) return { ok: false, error: "Pega el enlace completo del vídeo publicado." };
  const blocked = await creatorCannot(s.userId, "campaigns");
  if (blocked) return { ok: false, error: blocked };
  const { parseVideoUrl } = await import("@/lib/scraping/urls");
  const link = parseVideoUrl(p.data.url);
  if (!link.ok) return { ok: false, error: link.error };
  const admin = createAdminClient();
  const { data: app } = await admin.from("campaign_applications").select("platform, status").eq("campaign_id", p.data.campaign_id).eq("creator_id", s.userId).maybeSingle();
  if (!app || app.status !== "accepted") return { ok: false, error: "Solo puedes enviar vídeos a campañas en las que estás dentro." };
  if (link.platform !== app.platform) {
    return { ok: false, error: `En esta campaña participas con ${platformLabel(app.platform)}: el enlace tiene que ser de un vídeo de ${platformLabel(app.platform)}.` };
  }
  const { data, error } = await admin.rpc("submit_video_link", {
    p_creator: s.userId,
    p_campaign: p.data.campaign_id,
    p_url: link.url,
    p_platform: link.platform,
    p_external_id: link.key.split(":")[1] ?? null,
    p_video_key: link.key,
    p_handle: link.handle,
  });
  if (error) return { ok: false, error: toUserError(error, "submitVideoLink") };
  const videoId = (data as { video_id?: string } | null)?.video_id;
  after(async () => {
    if (!videoId) return;
    try {
      const { publicationCheckBlocked } = await import("@/lib/publication-review");
      if (await publicationCheckBlocked(videoId)) return;
      const { verifyPublication } = await import("@/lib/views");
      await verifyPublication(videoId);
    } catch (e) {
      reportError("submitVideoLink: verificación", e, { video: videoId });
    }
  });
  notifyLater("submitVideoLink", async () => {
    const email = await allowed("videoMail", `${p.data.campaign_id}:${s.userId}`);
    const { data: c } = await admin.from("campaigns").select("id, name, org_id").eq("id", p.data.campaign_id).maybeSingle();
    if (!c) return;
    const name = await creatorDisplayName(s.userId, s.profile.full_name);
    const { notifyOrg } = await import("@/lib/campaign-flow");
    await notifyOrg(c.org_id, `Nuevo vídeo en ${c.name}`, `${name} ha publicado un vídeo para «${c.name}».`, `${siteUrl()}/app/artista/campanas/${c.id}`, { wait: true, email });
  });
  revalidatePath("/app/creador/videos");
  revalidatePath(`/app/creador/campanas/${p.data.campaign_id}`);
  revalidatePath("/app/artista", "layout");
  return { ok: true, info: "Enlace enviado. Comprobamos que está publicado en unos minutos y te avisamos por email." };
}
