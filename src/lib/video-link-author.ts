import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { reportError } from "@/lib/db";
import { authorMismatch, campaignAuthorIds, campaignHandles, type PostStats } from "@/lib/publication";
import { parseVideoLink, tiktokPostUrl, withAccountHandle, type ParsedVideoLink, type VideoPlatform } from "@/lib/video-links";

/**
 * Comprobación de la cuenta AL PEGAR el enlace (A7/AD2 de la revisión del PDF de Joan, 07/12/2026: «cuando el influencer
 * pega el enlace»), antes de que el artista lo revise: se lee la publicación (Chartex en TikTok, Apify como respaldo y en
 * Instagram y YouTube) y se compara el id del autor con el de su cuenta vinculada (creator_accounts.external_user_id;
 * si no lo tenemos, el usuario que da la red). Si es de otra cuenta, el enlace se rechaza con un mensaje claro. Si no se
 * puede leer (sin clave, error pasajero, se acaba el tiempo), se acepta: la verificación después de aprobar lo vuelve a
 * mirar y, si es de otra cuenta, retiene el dinero (campaign_videos.author_mismatch_at, views.ts).
 *
 * También completa los enlaces de TikTok sin usuario (formas /embed/ o /v/, M6): se guardan con el @ de su cuenta
 * vinculada, que es con la que se leen.
 */

/** Tiempo máximo que espera el creador a la lectura (después se acepta y se comprueba más tarde). */
export const PASTE_CHECK_MS = 30_000;

export type PastedLink = { platform: VideoPlatform; url: string; handle: string | null };
export type PasteCheck = { ok: true; url: string; handle: string | null; checked: boolean } | { ok: false; error: string };

type Account = { handle: string; link_status: string; external_user_id: string | null };

/** Lectura de la publicación para comparar la cuenta; null si no se ha podido (pasajero). Exportada para los tests. */
export async function readPastedPost(link: ParsedVideoLink, linkedHandle: string | null, deadline: number): Promise<{ post: PostStats; viaAccount: boolean } | null> {
  const { fetchApifyPosts, apifyConfigured, postsConfigured } = await import("@/lib/scraping/apify-posts");
  const secsLeft = () => Math.floor((deadline - Date.now()) / 1000);
  if (link.platform === "tiktok") {
    // Chartex lista los vídeos de la cuenta vinculada: si está ahí, es suya (el id del autor lo confirma si viene).
    if (postsConfigured("tiktok") && linkedHandle && link.externalId) {
      const { fetchTikTokPosts } = await import("@/lib/scraping/chartex");
      const l = withAccountHandle(link, linkedHandle);
      try {
        const p = (await fetchTikTokPosts([l], { maxSecs: Math.min(12, secsLeft()) })).get(l.url);
        if (p?.found) return { post: p, viaAccount: true };
      } catch (e) {
        reportError("checkPastedLink: Chartex", e, { url: link.url });
      }
    }
    // No está en su cuenta (o Chartex no la tiene aún): Apify por la URL dice de quién es.
    if (!apifyConfigured() || secsLeft() < 20) return null;
    const p = (await fetchApifyPosts("tiktok", [link], { maxSecs: secsLeft() - 5 })).get(link.url);
    return p?.found ? { post: p, viaAccount: false } : null;
  }
  if (!postsConfigured(link.platform) || secsLeft() < 20) return null;
  const p = (await fetchApifyPosts(link.platform, [link], { maxSecs: secsLeft() - 5 })).get(link.url);
  return p?.found ? { post: p, viaAccount: false } : null;
}

/**
 * Comprueba el enlace pegado. `accountHandle`: la cuenta con la que se aceptó la propuesta (campaign_applications), si
 * la guarda. Nunca lanza: un fallo de lectura acepta el enlace (`checked: false`).
 */
export async function checkPastedLink(creatorId: string, link: PastedLink, accountHandle: string | null, opts: { timeoutMs?: number } = {}): Promise<PasteCheck> {
  const admin = createAdminClient();
  const { data: rows, error } = await admin.from("creator_accounts").select("id, handle, link_status, external_user_id").eq("creator_id", creatorId).eq("platform", link.platform);
  if (error) reportError("checkPastedLink: cuentas", error, { creatorId });
  const accounts = (rows ?? []) as (Account & { id: string })[];
  const handles = campaignHandles(accounts, accountHandle);
  const ids = campaignAuthorIds(accounts, accountHandle);
  // Sin cuenta vinculada: lo rechaza submit_video_link / submit_publication con su mensaje.
  if (!handles.length) return { ok: true, url: link.url, handle: link.handle, checked: false };
  let url = link.url;
  let handle = link.handle;
  const first = parseVideoLink(url);
  // TikTok sin usuario en el enlace (M6/L-V4): se guarda con el de su cuenta vinculada (si tiene una sola).
  if (link.platform === "tiktok" && !handle && first?.externalId && handles.length === 1) {
    handle = handles[0];
    url = tiktokPostUrl(handle, first.kind, first.externalId);
  }
  const parsed = parseVideoLink(url);
  if (!parsed) return { ok: true, url, handle, checked: false };
  const deadline = Date.now() + (opts.timeoutMs ?? PASTE_CHECK_MS);
  let read: Awaited<ReturnType<typeof readPastedPost>> = null;
  try {
    read = await Promise.race([readPastedPost(parsed, handles[0], deadline), new Promise<null>((r) => setTimeout(() => r(null), Math.max(0, deadline - Date.now())))]);
  } catch (e) {
    reportError("checkPastedLink: lectura", e, { url });
    read = null;
  }
  if (!read) return { ok: true, url, handle, checked: false };
  // Leída en la lista de su cuenta (Chartex): el @ es el suyo por construcción; solo cuenta el id del autor, si viene.
  const post = read.viaAccount ? { ...read.post, handle: null } : read.post;
  const wrong = authorMismatch(post, handles, ids);
  if (wrong) return { ok: false, error: wrong };
  // Id del autor que faltaba (cuentas vinculadas antes de guardarlo): se completa si la publicación es de su cuenta.
  const authorId = read.post.authorId?.trim();
  const target = accounts.find((a) => a.link_status === "linked" && a.handle.replace(/^@/, "").toLowerCase() === handles[0] && !a.external_user_id);
  if (authorId && target && handles.length === 1 && (read.viaAccount || read.post.handle?.toLowerCase() === handles[0])) {
    const { error: e } = await admin.from("creator_accounts").update({ external_user_id: authorId }).eq("id", target.id).is("external_user_id", null);
    if (e) reportError("checkPastedLink: id del autor", e, { account: target.id });
  }
  return { ok: true, url, handle, checked: true };
}
