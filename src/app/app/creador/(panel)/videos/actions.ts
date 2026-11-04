"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { siteUrl } from "@/lib/env";
import { platformLabel } from "@/lib/platforms";
import { parseVideoUrl } from "@/lib/scraping/urls";
import { allowed, creatorCannot, notifyLater, removeUpload, toUserError, verifyUpload } from "@/lib/creator/server";
import { fail, ok, type ActionResult } from "@/lib/creator/result";

/**
 * Sube un vídeo a una campaña (#37, #31, #290). El enlace tiene que ser de un vídeo de la red con la que participa
 * y, si lleva el usuario (TikTok), el de su cuenta vinculada. El archivo se comprueba en Storage (tipo y tamaño) y
 * se borra si la acción falla (#104). Máximo de vídeos, duplicados, bolsa y re-subida: en la función submit_video.
 */
export async function submitVideo(input: { campaign_id: string; video_url?: string; file_path?: string; caption?: string; resubmit_of?: string }): Promise<ActionResult> {
  const s = await requireRole("creator");
  const p = z
    .object({
      campaign_id: z.uuid(),
      video_url: z.string().trim().max(400, "Ese enlace es demasiado largo.").optional(),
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
  if (!p.data.video_url && !p.data.file_path) return fail("Pega el enlace del vídeo o sube el archivo.");
  const blocked = await creatorCannot(s.userId, "campaigns");
  if (blocked) return failAndClean(blocked);

  const admin = createAdminClient();
  const [{ data: app }, { data: accounts }] = await Promise.all([
    admin.from("campaign_applications").select("platform, status").eq("campaign_id", p.data.campaign_id).eq("creator_id", s.userId).maybeSingle(),
    admin.from("creator_accounts").select("platform, handle, link_status").eq("creator_id", s.userId).eq("link_status", "linked"),
  ]);
  if (!app || app.status !== "accepted") return failAndClean("Solo puedes subir vídeos a campañas en las que estás dentro.");
  const linked = (accounts ?? []).find((a) => a.platform === app.platform);
  if (!linked) return failAndClean(`Primero vincula tu cuenta de ${platformLabel(app.platform)} en Cuentas vinculadas: solo pagamos vídeos de cuentas demostradas como tuyas.`);

  let url: string | null = null;
  let key: string | null = null;
  if (p.data.video_url) {
    const v = parseVideoUrl(p.data.video_url);
    if (!v.ok) return failAndClean(v.error);
    if (v.platform !== app.platform) return failAndClean(`En esta campaña participas con ${platformLabel(app.platform)}: el enlace tiene que ser de un vídeo de ${platformLabel(app.platform)}.`);
    if (v.handle && v.handle !== linked.handle.toLowerCase()) return failAndClean(`Ese vídeo es de @${v.handle} y tu cuenta vinculada es @${linked.handle}. Solo pagamos vídeos publicados en tu cuenta.`);
    url = v.url;
    key = v.key;
  }
  if (path) {
    const bad = await verifyUpload("video", s.userId, path);
    if (bad) return fail(bad);
  }

  const { error } = await admin.rpc("submit_video", { p_creator: s.userId, p_campaign: p.data.campaign_id, p_video_url: url, p_video_key: key, p_file_path: path ?? null, p_caption: p.data.caption || null, p_resubmit_of: p.data.resubmit_of ?? null });
  if (error) return failAndClean(toUserError(error, "submitVideo"));

  const name = s.profile.full_name ?? "Un creador";
  notifyLater("submitVideo", async () => {
    // Un aviso por creador y campaña cada 10 minutos, aunque suba varios vídeos seguidos (#101).
    if (!(await allowed("videoMail", `${p.data.campaign_id}:${s.userId}`))) return;
    const { data: c } = await admin.from("campaigns").select("id, name, org_id").eq("id", p.data.campaign_id).maybeSingle();
    if (!c) return;
    const { notifyOrg } = await import("@/lib/campaign-flow");
    await notifyOrg(c.org_id, `Nuevo vídeo en ${c.name}`, `${name} ha subido ${p.data.resubmit_of ? "una nueva versión de su vídeo" : "un vídeo"} a «${c.name}». Revísalo y apruébalo desde tu panel.`, `${siteUrl()}/app/artista/campanas/${c.id}`);
  });
  revalidatePath("/app/creador/videos");
  revalidatePath(`/app/creador/campanas/${p.data.campaign_id}`);
  revalidatePath("/app/artista", "layout");
  return ok();
}
