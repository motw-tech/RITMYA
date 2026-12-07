import "server-only";
import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { siteUrl } from "@/lib/env";
import { platformLabel } from "@/lib/platforms";
import { allowed, creatorDisplayName, notifyLater, toUserError } from "@/lib/creator/server";
import { reportError } from "@/lib/db";

/** Nota visible para el creador cuando el admin envía el vídeo por él (decisión del 07/11/2026: que se vea). */
export const SENT_BY_RITMYA = "Enviado por Ritmya en tu nombre";

/**
 * Envío de un vídeo con su enlace (sin borrador), por el creador o por el admin en su nombre. submit_video_link crea el
 * vídeo «en revisión» con su enlace (comprobaciones de red, cuenta vinculada y enlace repetido) y sustituye al que había
 * que rehacer. Sin aprobación automática (12/11/2026): el artista (o Ritmya) lo da por bueno o pide rehacerlo; la
 * verificación de la publicación (Apify) y el pago empiezan al aprobarlo (reviewVideo).
 */
export async function sendVideoLink(creatorId: string, campaignId: string, url: string, by: { kind: "creator"; name: string | null } | { kind: "admin"; actorId: string }): Promise<{ ok: boolean; error?: string; videoId?: string }> {
  const [{ parseAnyVideoUrl }, { expandShortVideoUrl }, { isProductPlatform }] = await Promise.all([import("@/lib/scraping/urls"), import("@/lib/scraping/short-links"), import("@/lib/platforms")]);
  const admin = createAdminClient();
  const { data: app } = await admin.from("campaign_applications").select("id, platform, status, format, account_handle").eq("campaign_id", campaignId).eq("creator_id", creatorId).maybeSingle();
  if (!app || app.status !== "accepted" || !isProductPlatform(app.platform)) return { ok: false, error: by.kind === "admin" ? "Ese creador no está dentro de esta campaña." : "Solo puedes enviar vídeos a campañas en las que estás dentro." };
  // El enlace corto de «Compartir» en TikTok (vm.tiktok.com/…) se abre aquí: el creador no tiene que buscar la dirección completa.
  // La forma habitual o cualquier otra que sepamos leer, siempre con su clave (M6: lo que no se sabe leer se rechaza).
  const link = parseAnyVideoUrl(await expandShortVideoUrl(url), app.platform);
  if (!link.ok) return { ok: false, error: link.error };
  if (link.platform !== app.platform) {
    return { ok: false, error: `En esta campaña participa con ${platformLabel(app.platform)}: el enlace tiene que ser de un vídeo de ${platformLabel(app.platform)}.` };
  }
  // Formato de su propuesta (A7, 06/12/2026): fotos o vídeo, cuando el enlace lo dice (TikTok …/photo/… o …/video/…).
  // register_publication lo vuelve a comprobar en SQL.
  const { postKindMismatch } = await import("@/lib/video-links");
  const wrongKind = postKindMismatch(link.kind, app.format);
  if (wrongKind) return { ok: false, error: by.kind === "admin" ? wrongKind.replace("participas", "participa").replace("pega el enlace de tu", "el enlace tiene que ser de su") : wrongKind };
  // De su cuenta, por el id del autor, antes de que lo revise el artista (A7/AD2). Si no se puede leer, se acepta y se
  // comprueba al verificar. Completa el @ de los enlaces de TikTok que no lo llevan (M6).
  const { checkPastedLink } = await import("@/lib/video-link-author");
  const pasted = await checkPastedLink(creatorId, { platform: link.platform, url: link.url, handle: link.handle }, app.account_handle ?? null);
  if (!pasted.ok) return { ok: false, error: by.kind === "admin" ? pasted.error.replace("tu cuenta vinculada", "su cuenta vinculada").replace("Pega el enlace de una publicación tuya.", "Tiene que ser una publicación suya.") : pasted.error };
  // Un vídeo suyo que «No cumple» y aún no se ha pagado sigue reservando su precio en la bolsa: el enlace nuevo lo
  // sustituye (submit_publication sobre ese mismo vídeo) en vez de crear otro, para no reservar dos veces.
  const { data: failed } = await admin
    .from("campaign_videos")
    .select("id")
    .eq("campaign_id", campaignId)
    .eq("creator_id", creatorId)
    .eq("status", "approved")
    .eq("publication_status", "failed")
    // Solo de su participación actual: si salió y volvió a entrar con otro precio, el vídeo antiguo no se reutiliza.
    .eq("application_id", app.id)
    .is("earning_id", null)
    .order("created_at")
    .limit(1)
    .maybeSingle();
  const { data, error } = failed
    ? await admin
        .rpc("submit_publication", {
          p_creator: creatorId,
          p_video: failed.id,
          p_url: pasted.url,
          p_platform: link.platform,
          p_external_id: link.key?.split(":")[1] ?? null,
          p_video_key: link.key ?? undefined,
          p_handle: pasted.handle,
        })
        .then((r) => ({ data: r.error ? null : { video_id: failed.id }, error: r.error }))
    : await admin.rpc("submit_video_link", {
    p_creator: creatorId,
    p_campaign: campaignId,
    p_url: pasted.url,
    p_platform: link.platform,
    p_external_id: link.key?.split(":")[1] ?? null,
    p_video_key: link.key ?? undefined,
    p_handle: pasted.handle,
  });
  if (error) {
    // Sin bolsa o sin saldo de la organización (11/11/2026): el mensaje de la base de datos es para el artista (su saldo,
    // «amplía la bolsa»…). Al creador se le dice qué pasa en su idioma y se avisa a la organización.
    if (by.kind === "creator" && (error.hint === "budget_exceeded" || error.hint === "insufficient_balance")) {
      after(async () => {
        try {
          const { data: c } = await admin.from("campaigns").select("org_id, name").eq("id", campaignId).maybeSingle();
          if (!c) return;
          const { notifyOrg } = await import("@/lib/notify");
          const what = error.hint === "budget_exceeded" ? "la campaña no tiene presupuesto libre" : "vuestro saldo no cubre";
          await notifyOrg(c.org_id, `Un creador no puede enviar su vídeo · ${c.name}`, `Un creador de «${c.name}» ha intentado enviar su vídeo publicado, pero ${what} su precio. Añade saldo o amplía el presupuesto para que pueda enviarlo.`, `${siteUrl()}/app/artista/campanas/${campaignId}`, { label: "Ver la campaña" });
        } catch (e) {
          reportError("sendVideoLink: aviso sin saldo", e, { campaign: campaignId });
        }
      });
      return { ok: false, error: "Ahora mismo la campaña no tiene presupuesto para pagar tu vídeo. Ya hemos avisado al artista: guarda tu enlace y vuelve a enviarlo en unas horas." };
    }
    return { ok: false, error: toUserError(error, "sendVideoLink") };
  }
  const videoId = (data as { video_id?: string } | null)?.video_id;
  if (videoId && by.kind === "admin") {
    const { error: e } = await admin.from("campaign_videos").update({ org_comment: SENT_BY_RITMYA }).eq("id", videoId);
    if (e) reportError("sendVideoLink: nota de Ritmya", e, { video: videoId });
  }
  // Un enlace de un vídeo ya aprobado («No cumple» → enlace nuevo) se comprueba al momento; uno nuevo espera al visto bueno.
  if (failed) {
    after(async () => {
      if (!videoId) return;
      try {
        const { publicationCheckBlocked } = await import("@/lib/publication-review");
        if (await publicationCheckBlocked(videoId)) return;
        const { verifyPublication } = await import("@/lib/views");
        await verifyPublication(videoId);
      } catch (e) {
        reportError("sendVideoLink: verificación", e, { video: videoId });
      }
    });
  }
  notifyLater("sendVideoLink", async () => {
    const email = await allowed("videoMail", `${campaignId}:${creatorId}`);
    const { data: c } = await admin.from("campaigns").select("id, name, org_id, review_mode").eq("id", campaignId).maybeSingle();
    if (!c) return;
    const name = await creatorDisplayName(creatorId, by.kind === "creator" ? by.name : null);
    const { notifyOrg } = await import("@/lib/campaign-flow");
    // «Gestionad las aprobaciones por mí»: lo revisa Ritmya (auditoría 14/11/2026). A la organización solo se le informa
    // y el aviso para revisarlo va al equipo de Ritmya.
    const ritmya = c.review_mode === "ritmya";
    await notifyOrg(
      c.org_id,
      failed ? `Nuevo enlace en ${c.name}` : ritmya ? `Vídeo nuevo en ${c.name}` : `Vídeo por revisar en ${c.name}`,
      failed
        ? `${name} ha enviado un enlace nuevo de su vídeo para «${c.name}».`
        : ritmya
          ? `${name} ha publicado su vídeo para «${c.name}». Lo revisa Ritmya: te avisamos cuando esté aprobado.`
          : `${name} ha publicado su vídeo para «${c.name}». Revísalo: dale el visto bueno o pídele que lo rehaga.`,
      `${siteUrl()}/app/artista/campanas/${c.id}?t=videos`,
      { wait: true, email: email && !ritmya, onlyVideoReviewers: !failed && !ritmya },
    );
    if (ritmya && !failed && email) {
      const { adminRecipients, sendEmail, simpleMail } = await import("@/lib/email");
      for (const to of await adminRecipients()) {
        await sendEmail(simpleMail(to, `Vídeo por revisar en ${c.name}`, `${name} ha publicado su vídeo para «${c.name}» y la campaña la revisa Ritmya: dale el visto bueno o pide que lo rehaga.`, { label: "Revisar el vídeo", href: `${siteUrl()}/app/admin/campanas/${c.id}` }));
      }
    }
  });
  revalidatePath("/app/creador/videos");
  revalidatePath(`/app/creador/campanas/${campaignId}`);
  revalidatePath("/app/artista", "layout");
  revalidatePath(`/app/admin/campanas/${campaignId}`);
  return { ok: true, videoId };
}
