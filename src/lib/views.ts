import "server-only";
import { after } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { adminRecipients, mailDone, sendEmail, simpleMail } from "@/lib/email";
import { siteUrl } from "@/lib/env";
import { formatMoney, formatNumber } from "@/lib/pricing";
import { reportError, toJson } from "@/lib/db";
import { getCampaignFlow } from "@/lib/campaign-settings";
import { authorMismatch, campaignAuthorIds, campaignHandles, checkPublication, measureOutcome, priorityBatches, removedNoticeText, reviewNoticeKey, staleDecision, verifyNotice, type PostStats, type PublicationVerdict } from "@/lib/publication";
import { bonusLostText, bonusNotice } from "@/lib/bonus";
import { expectedPostKind, parseVideoLink, withAccountHandle, type ParsedVideoLink, type VideoPlatform } from "@/lib/video-links";
import { CHARTEX_PHOTO_MISSING, tiktokIdDate } from "@/lib/scraping/chartex-parse";
import { anyPostsConfigured, fetchPosts, postsConfigured } from "@/lib/scraping/apify-posts";
import { campaignBudget, campaignMoney, notifyBudgetThreshold, notifyOrg, notifyPublicationCharge, orgBalance, orgLeftMoney, orgMoney } from "@/lib/campaign-flow";
import { sendEachOnce, sendOnce } from "@/lib/cron/run";
import { deliverableEmail, userEmail } from "@/lib/notify";
import { fetchAll } from "@/lib/paginate";

/**
 * Vídeos publicados: verificación del enlace (#291), medición de views (#146, #117) y bonus a 30 días (#289).
 * Lo usan las tareas programadas (/api/cron/*) y la acción del creador al pegar el enlace. Todo lo que toca
 * dinero o estados pasa por funciones SQL transaccionales (verify_publication, record_video_metrics,
 * evaluate_video_bonus); aquí se leen las redes (TikTok con Chartex; Instagram y YouTube con Apify) y se envían los avisos.
 * La medición se guarda con p_source = 'apify', que en la base de datos significa «lectura automática» (sea cual sea el proveedor).
 */

const db = () => createAdminClient();

/** Emails del equipo activo; lanza si no se puede leer (el aviso se reintenta, ver sendOnce). */
async function orgEmails(orgId: string): Promise<string[]> {
  const { data, error } = await db().from("organization_members").select("email").eq("org_id", orgId).eq("status", "active");
  if (error) throw new Error(error.message);
  return (data ?? []).flatMap((m) => deliverableEmail(m.email) ?? []);
}

export type VerifyResult = { result: "verified" | "failed" | "review" | "waiting" | "skipped" | "error"; notes: string[] };

/**
 * Avisos de la verificación: con `background` (tarea programada) salen después de responder (after), fuera del
 * presupuesto de tiempo de la tarea; si no, se esperan (acción del creador o de la organización).
 */
type NoticeMode = { background?: boolean };

async function runNotice(mode: NoticeMode, context: string, videoId: string, fn: () => Promise<void>) {
  const safe = async () => {
    try {
      await fn();
    } catch (e) {
      reportError(context, e, { videoId });
    }
  };
  if (mode.background) after(safe);
  else await safe();
}

/**
 * Verifica automáticamente el enlace de un vídeo en estado "submitted". Si la red no da datos suficientes o hay
 * dudas, lo deja para revisión manual (la organización o el admin lo verifican desde la campaña).
 */
export async function verifyPublication(videoId: string, prefetched?: PostStats, fetchedUrl?: string, mode: NoticeMode = {}): Promise<VerifyResult> {
  const r = await checkPublicationLink(videoId, prefetched, fetchedUrl, mode);
  // Lo que sigue pendiente no se vuelve a intentar enseguida (#298): en revisión manual, cada 3 días; esperando a
  // que la red lo muestre o con error de Apify, en 6 h. Así no bloquea a los enlaces nuevos ni se paga Apify en bucle.
  const retryH = r.result === "review" ? 72 : r.result === "waiting" || r.result === "error" ? 6 : null;
  if (retryH != null) await deferCheck(videoId, retryH);
  // Revisión manual (#326): la organización recibe UN aviso por enlace, salga al pegarlo, en la tarea diaria o al
  // volver a comprobarlo.
  if (verifyNotice(r.result) === "org_review") {
    await runNotice(mode, "verifyPublication: aviso de revisión", videoId, async () => {
      const { data: v } = await db().from("campaign_videos").select("publication_submitted_at").eq("id", videoId).maybeSingle();
      const key = reviewNoticeKey(videoId, v?.publication_submitted_at ?? null);
      await sendOnce(key, () => notifyPublicationForReview(videoId, r.notes, key));
    });
  }
  return r;
}

/** Deja el enlace en revisión manual con el motivo (lo cuentan «Te toca» y los contadores de los paneles, #326). */
async function markForReview(videoId: string, url: string, notes: string[], checks?: ReturnType<typeof toJson>) {
  // Solo si sigue siendo el enlace comprobado: no se marca para revisión un enlace nuevo que nadie ha mirado.
  const { error } = await db()
    .from("campaign_videos")
    .update({ verification: checks ?? toJson({ manual: true, notes, auto: false, at: new Date().toISOString() }), verification_note: notes.join(" ") || null })
    .eq("id", videoId)
    .eq("publication_status", "submitted")
    .eq("published_url", url);
  if (error) reportError("verifyPublication: revisión manual", error, { videoId });
}

/**
 * Nota interna para Ritmya (AD4, 06/12/2026): la publicación la aprobó el artista y queda verificada, pero la
 * comprobación automática ha visto algo raro (otra cuenta, otro formato, no se encuentra o no se sabe leer). Solo la ve
 * el admin (publication_admin_notes, sin acceso para creadores ni artistas) y le llega un aviso por enlace.
 */
async function addPublicationAdminNote(videoId: string, url: string, notes: string[], checks: ReturnType<typeof toJson>, mode: NoticeMode) {
  const { error } = await db().from("publication_admin_notes").upsert({ video_id: videoId, url, note: notes.join(" "), checks }, { onConflict: "video_id,url", ignoreDuplicates: true });
  if (error) {
    reportError("verifyPublication: nota interna", error, { videoId });
    return;
  }
  await runNotice(mode, "verifyPublication: aviso de nota interna", videoId, async () => {
    await sendOnce(`pub-admin-note:${videoId}:${url}`, async () => {
      const { data: v } = await db().from("campaign_videos").select("campaign_id").eq("id", videoId).maybeSingle();
      const { data: c } = v ? await db().from("campaigns").select("name").eq("id", v.campaign_id).maybeSingle() : { data: null };
      const to = await adminRecipients();
      if (!to.length) return true;
      return sendEachOnce(`pub-admin-note:${videoId}:${url}:mail`, to.map((email) => simpleMail(email, `Publicación aprobada con dudas · ${c?.name ?? "campaña"}`, `El artista aprobó esta publicación y queda verificada, pero la comprobación automática ha visto esto: ${notes.join(" ")} La aprobación no se ha deshecho; revísala si hace falta.`, { label: "Ver la bandeja", href: `${siteUrl()}/app/admin?tipo=campanas` })));
    });
  });
}

/**
 * Usuario de TikTok vinculado ahora por cada creador (L-V1): Chartex lista los vídeos por cuenta y el @ guardado en el
 * enlace puede ser viejo (si cambió de usuario, cada lectura daba error para siempre) o faltar (formas /embed/, M6).
 * Si falla la consulta, mapa vacío: se lee con el @ del enlace, como antes.
 */
async function currentTikTokHandles(creatorIds: string[]): Promise<Map<string, string>> {
  const ids = [...new Set(creatorIds.filter(Boolean))];
  const out = new Map<string, string>();
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await db().from("creator_accounts").select("creator_id, handle").eq("platform", "tiktok").eq("link_status", "linked").in("creator_id", ids.slice(i, i + 200));
    if (error) {
      reportError("views: cuentas de TikTok vinculadas", error, { n: ids.length });
      continue;
    }
    for (const a of data ?? []) out.set(a.creator_id, a.handle);
  }
  return out;
}

/** Creador de cada vídeo (para leer TikTok con su cuenta vinculada, L-V1). */
async function videoCreators(videoIds: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (let i = 0; i < videoIds.length; i += 200) {
    const { data, error } = await db().from("campaign_videos").select("id, creator_id").in("id", videoIds.slice(i, i + 200));
    if (error) {
      reportError("views: creadores de los vídeos", error, { n: videoIds.length });
      continue;
    }
    for (const v of data ?? []) out.set(v.id, v.creator_id);
  }
  return out;
}

/** Días sin poder leer una publicación de fotos antes de avisar a Ritmya (A1). */
export const PHOTO_UNREAD_ALERT_DAYS = 3;

/**
 * Publicación de fotos que ni Chartex ni Apify devuelven desde hace días (A1): un aviso a Ritmya por vídeo, para que
 * anote las views a mano (si no, no compite por premios ni suma en el informe). La medición la sigue intentando a diario.
 */
async function notifyPhotoUnread(videoId: string): Promise<void> {
  try {
    await sendOnce(`photo-unread:${videoId}`, async () => {
      const { data: v, error } = await db().from("campaign_videos").select("campaign_id, published_url").eq("id", videoId).maybeSingle();
      if (error) throw new Error(error.message);
      if (!v) return true;
      const { data: c } = await db().from("campaigns").select("id, name").eq("id", v.campaign_id).maybeSingle();
      const name = c?.name ?? "una campaña";
      const to = await adminRecipients();
      if (!to.length) return true;
      return await sendEachOnce(`photo-unread:${videoId}:mail`, to.map((email) => simpleMail(email, `Publicación de fotos sin views · ${name}`, `Desde hace más de ${PHOTO_UNREAD_ALERT_DAYS} días no podemos leer las views de una publicación de fotos de TikTok de «${name}» (${v.published_url ?? "sin enlace"}): ni Chartex ni Apify la devuelven. Anota sus views a mano en la campaña; si no, no compite por los premios ni suma en el informe. Vídeo ${videoId}.`, { label: "Anotar views", href: `${siteUrl()}/app/admin/campanas/${v.campaign_id}` })));
    });
  } catch (e) {
    reportError("notifyPhotoUnread", e, { videoId });
  }
}

/**
 * La comprobación antes de un cobro no se ha podido hacer (AD3d): sin lector de la red, lectura fallida o enlace que no
 * sabemos leer. No se retiene nada; se avisa a Ritmya (como mucho una vez al día por creador) para que lo mire antes de
 * pagar, que es manual.
 */
async function notifyPayoutRecheckFailed(creatorId: string, why: string): Promise<void> {
  try {
    await sendOnce(`payout-recheck-failed:${creatorId}:${new Date().toISOString().slice(0, 10)}`, async () => {
      const to = await adminRecipients();
      if (!to.length) return true;
      return await sendEachOnce(`payout-recheck-failed:${creatorId}:${new Date().toISOString().slice(0, 10)}:mail`, to.map((email) => simpleMail(email, "Cobro pedido sin comprobar los vídeos", `Un creador ha pedido el cobro y no hemos podido comprobar que sus vídeos siguen publicados: ${why} No se ha retenido nada: antes de pagarlo, comprueba a mano que los vídeos siguen publicados.`, { label: "Ver el creador", href: `${siteUrl()}/app/admin/creadores/${creatorId}` })));
    });
  } catch (e) {
    reportError("notifyPayoutRecheckFailed", e, { creatorId });
  }
}

/**
 * Publicación de otra cuenta descubierta después de aprobarla (A7): además de la nota interna, se marca para que su
 * dinero quede retenido (earning_on_hold mira campaign_videos.author_mismatch_at).
 */
async function markAuthorMismatch(videoId: string) {
  const { error } = await db()
    .from("campaign_videos")
    .update({ author_mismatch_at: new Date().toISOString() })
    .eq("id", videoId)
    .is("author_mismatch_at", null);
  if (error) reportError("verifyPublication: otra cuenta", error, { videoId });
}

async function deferCheck(videoId: string, hours: number) {
  const { error } = await db().from("campaign_videos").update({ publication_check_after: new Date(Date.now() + hours * 3_600_000).toISOString() }).eq("id", videoId).eq("publication_status", "submitted");
  if (error) reportError("verifyPublication: siguiente intento", error, { videoId });
}

async function checkPublicationLink(videoId: string, prefetched?: PostStats, fetchedUrl?: string, mode: NoticeMode = {}): Promise<VerifyResult> {
  const admin = db();
  const { data: v } = await admin
    .from("campaign_videos")
    .select("id, campaign_id, creator_id, application_id, status, publication_status, published_url, platform, decided_at, publish_deadline_at, publication_submitted_at")    .eq("id", videoId)
    .maybeSingle();
  if (!v || v.status !== "approved" || v.publication_status !== "submitted" || !v.published_url) return { result: "skipped", notes: [] };
  // Lo leído en el lote es de otro enlace (el creador pegó uno nuevo mientras tanto): el nuevo se comprueba aparte.
  if (prefetched && fetchedUrl != null && fetchedUrl !== v.published_url) return { result: "skipped", notes: [] };
  const url = v.published_url;
  const flow = await getCampaignFlow();
  const link = parseVideoLink(url);
  // Enlace pegado antes de la aprobación (flujo del 12/11/2026): el artista aprobó viendo esta publicación. Si el
  // creador pega otro después (tras un «no válido»), ese sí se comprueba entero.
  const reviewed = !!v.publication_submitted_at && !!v.decided_at && new Date(v.publication_submitted_at) <= new Date(v.decided_at);
  const submittedAgoH = v.publication_submitted_at ? (Date.now() - new Date(v.publication_submitted_at).getTime()) / 3_600_000 : 99;
  // «Lo que el artista aprueba, queda aprobado» (AD4, 06/12/2026): lo que no se puede comprobar solo no vuelve a
  // revisión; queda verificada y la duda va a Ritmya como nota interna.
  let forced: string[] | null = null;
  let post: PostStats = { found: false };
  if (!flow.auto_verify || (link && !postsConfigured(link.platform))) {
    const notes = [flow.auto_verify ? `Sin lectura automática de ${link?.platform === "tiktok" ? "TikTok (falta la clave de Chartex)" : "esta red (falta APIFY_TOKEN)"}: revisión manual.` : "Verificación automática desactivada: revisión manual."];
    if (!reviewed) {
      await markForReview(v.id, url, notes);
      return { result: "review", notes };
    }
    forced = [notes[0].replace(/: revisión manual\.$/, ".")];
  } else if (!link) {
    if (!reviewed) {
      const notes = ["Enlace que no sabemos leer: revisión manual."];
      await markForReview(v.id, url, notes);
      return { result: "review", notes };
    }
    forced = ["Enlace que no sabemos leer automáticamente: no hemos podido comprobar la cuenta ni medir las views."];
  } else {
    try {
      // Primero con el @ del enlace: si es de otra cuenta, así se ve de quién es (A7).
      post = prefetched ?? (await fetchPosts(link.platform, [link])).get(link.url) ?? { found: false };
      // TikTok que no aparece con ese @: se lee con su cuenta vinculada de ahora (L-V1: si cambió de usuario, el @ del
      // enlace es viejo y Chartex daba error para siempre).
      if (!post.found && link.platform === "tiktok") {
        const readLink = withAccountHandle(link, (await currentTikTokHandles([v.creator_id])).get(v.creator_id));
        if (readLink !== link) {
          const alt = (await fetchPosts("tiktok", [readLink])).get(readLink.url);
          if (alt && (alt.found || (post.error && !alt.error))) post = alt;
        }
      }
    } catch (e) {
      reportError("verifyPublication: lectura de la red", e, { videoId });
      return { result: "error", notes: ["No hemos podido leer la red ahora mismo."] };
    }
    // Error puntual de la red con este enlace: no es «no encontrado»; se reintenta más tarde. Una publicación de fotos
    // que el lector no devuelve (A1) y que el artista ya aprobó no se queda esperando para siempre: pasado un día, queda
    // verificada con la nota.
    if (!post.found && post.error) {
      if (reviewed && link.kind === "photo" && submittedAgoH >= 24) forced = ["Publicación de fotos que el lector no devuelve: no hemos podido comprobar la cuenta ni medir las views."];
      else {
        reportError("verifyPublication: error de la red", new Error(post.error), { videoId });
        return { result: "error", notes: ["No hemos podido leer la red ahora mismo."] };
      }
    }
    // Recién publicado: la red puede tardar en mostrarlo. Se reintenta en la siguiente pasada.
    if (!forced && !post.found && submittedAgoH < 24) return { result: "waiting", notes: ["Todavía no vemos el vídeo publicado."] };
  }

  const platform = link?.platform ?? (v.platform as VideoPlatform | null);
  const [{ data: c }, { data: accounts }] = await Promise.all([
    admin.from("campaigns").select("id, name, org_id, hashtags").eq("id", v.campaign_id).maybeSingle(),
    platform ? admin.from("creator_accounts").select("handle, platform, link_status, external_user_id").eq("creator_id", v.creator_id).eq("platform", platform) : Promise.resolve({ data: [] as { handle: string; platform: string; link_status: string; external_user_id: string | null }[] }),
  ]);
  // Solo vale la cuenta con la que se aceptó la propuesta, aunque después se vincule otra (#328).
  const { data: app } = v.application_id ? await admin.from("campaign_applications").select("account_handle, format").eq("id", v.application_id).maybeSingle() : { data: null };
  if (!c) return { result: "skipped", notes: [] };
  const linkedHandles = campaignHandles(accounts ?? [], app?.account_handle ?? null);
  const linkedAuthorIds = campaignAuthorIds(accounts ?? [], app?.account_handle ?? null);
  const verdict: PublicationVerdict = forced
    ? { checks: { found: "unknown", owner: "unknown", sound: "n/a", hashtags: "n/a", window: "n/a", format: "n/a" }, verdict: "verified", notes: forced, fix: [], internal: forced }
    : checkPublication(post, {
        platform: link!.platform,
        linkedHandles,
        linkedAuthorIds,
        expectedKind: expectedPostKind(app?.format),
        postKind: link!.kind ?? null,
        requiredHashtags: c.hashtags ?? [],
        approvedAt: new Date(v.decided_at ?? Date.now()),
        deadline: v.publish_deadline_at ? new Date(v.publish_deadline_at) : null,
        graceHours: flow.publish_grace_hours,
        reviewedByArtist: reviewed,
      });
  // La verificación la pueden leer el creador y el artista: las dudas internas (AD4) no van aquí, sino a la nota interna.
  const checksData = { ...verdict.checks, handle: post.handle ?? null, author_id: post.authorId ?? null, views: post.views ?? null, published_at: post.publishedAt?.toISOString() ?? null, auto: !forced, at: new Date().toISOString() };
  const checks = toJson({ ...checksData, notes: verdict.internal.length ? [] : verdict.notes });
  const internalChecks = toJson({ ...checksData, notes: verdict.notes });

  if (verdict.verdict === "review") {
    // Se guarda el resultado para que quien revise vea qué no se ha podido comprobar.
    await markForReview(v.id, url, verdict.notes, checks);
    return { result: "review", notes: verdict.notes };
  }

  const ok = verdict.verdict === "verified";
  const { data, error } = await admin.rpc("verify_publication", {
    p_video: v.id,
    p_actor: null,
    p_by: "system",
    p_ok: ok,
    p_checks: checks,
    // La nota la ve el creador en Mis vídeos: solo lo que tiene que corregir.
    p_note: ok ? null : verdict.fix.join(" "),
    p_published_at: post.publishedAt?.toISOString() ?? null,
    // El enlace que se ha leído: si el creador lo ha cambiado entretanto, no se decide sobre el nuevo.
    p_expected_url: url,
  });
  if (error && staleDecision(error)) return { result: "skipped", notes: [] };
  if (error) {
    reportError("verifyPublication: rpc", error, { videoId });
    return { result: "error", notes: [error.message] };
  }
  // Con pay_on = 'publication' verificar = cargar: aviso del cargo y de la bolsa a la organización (#304).
  const r = (data ?? {}) as { paid?: boolean; price_cents?: number; no_balance?: boolean };
  const paid = !!r.paid;
  // Aprobada y de otra cuenta (A7): su dinero queda retenido (author_mismatch_at) y se dice en la nota interna.
  const otherAccount = ok && reviewed && !forced && !!authorMismatch(post, linkedHandles, linkedAuthorIds);
  if (otherAccount) {
    await markAuthorMismatch(v.id);
    verdict.internal.push("Su dinero queda retenido (no se puede cobrar) hasta que lo revises.");
  }
  // Dudas de una publicación que el artista ya aprobó (AD4): nota interna para Ritmya (bandeja del admin) y un aviso.
  if (ok && verdict.internal.length) await addPublicationAdminNote(v.id, url, verdict.internal, otherAccount ? toJson({ ...checksData, notes: verdict.internal }) : internalChecks, mode);
  if (ok && post.found && post.views != null) {
    const { error: mError } = await admin.rpc("record_video_metrics", { p_video: v.id, p_found: true, p_views: post.views, p_likes: post.likes ?? null, p_comments: post.comments ?? null, p_shares: post.shares ?? null, p_source: "apify", p_raw: null, p_actor: null });
    if (mError) reportError("verifyPublication: primera medición", mError, { videoId });
  }
  await runNotice(mode, "verifyPublication: avisos", videoId, async () => {
    // Con pay_on = 'publication' verificar = cargar: aviso del cargo y de la bolsa a la organización (#304).
    if (ok && paid) {
      try {
        await notifyPublicationCharge(v.campaign_id, r.price_cents ?? 0, "system", { wait: true });
      } catch (e) {
        reportError("verifyPublication: aviso del cargo", e, { videoId });
      }
    }
    // Verificada pero sin saldo de la organización: el pago queda pendiente (aviso a la organización y a Ritmya, una vez).
    if (ok && r.no_balance) await notifyPublicationWithoutBalance(v.id);
    const email = await userEmail(v.creator_id).catch((e) => {
      reportError("verifyPublication: email del creador", e, { videoId });
      return null;
    });
    if (email) {
      await sendEmail(
        ok
          ? simpleMail(email, `Publicación verificada · ${c.name}`, `Hemos comprobado tu vídeo publicado en «${c.name}». ¡Todo correcto!${paid ? " El pago ya está en tu saldo." : r.no_balance ? ` ${PAYMENT_PENDING_TEXT}` : ""} Seguiremos sus views durante ${flow.bonus_day} días.`, { label: "Mis vídeos", href: `${siteUrl()}/app/creador/videos` })
          : simpleMail(email, `Revisa tu publicación · ${c.name}`, `Tu vídeo publicado en «${c.name}» no cumple lo que pide la campaña: ${verdict.fix.join(" ")} Corrígelo y pega el enlace de nuevo desde Mis campañas → Pendientes de publicar.`, { label: "Mis campañas", href: `${siteUrl()}/app/creador/mis-campanas?apartado=pendientes` }),
      );
    }
  });
  return { result: ok ? "verified" : "failed", notes: verdict.notes };
}

/** Presupuesto de tiempo de una tarea programada: la función tiene maxDuration = 300 s (#298). */
const CRON_BUDGET_MS = 240_000;

/**
 * Verifica los enlaces pendientes (tarea programada, #298): primero los que nunca se han intentado y después por
 * fecha de siguiente intento (los de revisión manual esperan 3 días y no bloquean a los nuevos). Agrupa los
 * enlaces por red en una sola ejecución de Apify por lote y se para antes de agotar el tiempo de la función:
 * lo que no cabe queda para la siguiente pasada. La hora límite se comprueba por vídeo y los avisos salen después
 * de responder (after), sin gastar el presupuesto de la tarea.
 */
export async function verifyPendingPublications(opts: { limit?: number; batch?: number; budgetMs?: number; deadline?: number } = {}) {
  const started = Date.now();
  // Hora límite compartida con el resto de la tarea (payPendingPublications va antes, G4).
  const deadline = opts.deadline ?? started + (opts.budgetMs ?? CRON_BUDGET_MS);
  const batch = opts.batch ?? 20;
  const { data, error } = await db()
    .from("campaign_videos")
    .select("id, published_url")
    .eq("status", "approved")
    .eq("publication_status", "submitted")
    .or(`publication_check_after.is.null,publication_check_after.lte.${new Date().toISOString()}`)
    .order("publication_check_after", { ascending: true, nullsFirst: true })
    .order("publication_submitted_at", { ascending: true })
    .limit(opts.limit ?? 100);
  if (error) throw new Error(error.message);
  const counts: Record<string, number> = {};
  const count = (r: VerifyResult) => (counts[r.result] = (counts[r.result] ?? 0) + 1);
  const flow = await getCampaignFlow();
  const auto = flow.auto_verify;

  // Lotes: por red, hasta `batch` enlaces con id en una ejecución; los cortos sin id, de uno en uno.
  const groups = new Map<VideoPlatform, { id: string; url: string; link: ParsedVideoLink }[]>();
  const chunks: { platform: VideoPlatform | null; items: { id: string; url: string | null; link: ParsedVideoLink | null }[] }[] = [];
  for (const v of data ?? []) {
    const parsed = auto && v.published_url ? parseVideoLink(v.published_url) : null;
    const link = parsed && postsConfigured(parsed.platform) ? parsed : null;
    if (!link || !v.published_url) chunks.push({ platform: null, items: [{ id: v.id, url: v.published_url, link: null }] });
    else groups.set(link.platform, [...(groups.get(link.platform) ?? []), { id: v.id, url: v.published_url, link }]);
  }
  for (const [platform, list] of groups) {
    const full = list.filter((x) => x.link.externalId);
    for (let i = 0; i < full.length; i += batch) chunks.push({ platform, items: full.slice(i, i + batch) });
    for (const x of list.filter((y) => !y.link.externalId)) chunks.push({ platform, items: [x] });
  }

  let deferred = 0;
  for (const chunk of chunks) {
    const left = deadline - Date.now();
    if (left < 45_000) {
      deferred += chunk.items.length;
      continue;
    }
    if (!chunk.platform) {
      // Sin verificación automática o enlace que no sabemos leer: revisión manual (sin llamar a Apify).
      for (const x of chunk.items) {
        if (Date.now() > deadline - 15_000) {
          deferred++;
          continue;
        }
        count(await verifyPublication(x.id, undefined, undefined, { background: true }));
      }
      continue;
    }
    let posts: Map<string, PostStats> | null = null;
    try {
      posts = await fetchPosts(chunk.platform, chunk.items.map((x) => x.link!), { maxSecs: Math.floor((left - 30_000) / 1000) });
    } catch (e) {
      reportError("verifyPendingPublications: lectura de la red", e, { platform: chunk.platform, n: chunk.items.length });
    }
    for (const x of chunk.items) {
      if (!posts) {
        count({ result: "error", notes: [] });
        await deferCheck(x.id, 6);
        continue;
      }
      // Cada vídeo hace varias escrituras: se para con margen aunque el lote ya esté leído (lo que falta, mañana).
      if (Date.now() > deadline - 15_000) {
        deferred++;
        continue;
      }
      // Con el enlace leído: si el creador lo ha cambiado mientras tanto, no se decide sobre el nuevo (G1).
      count(await verifyPublication(x.id, posts.get(x.link!.url) ?? { found: false }, x.url ?? undefined, { background: true }));
    }
  }
  // errors: lo que lee el registro de tareas (itemErrors) para marcar la ejecución «con errores» (#313).
  return { checked: (data?.length ?? 0) - deferred, deferred, ...counts, errors: counts.error ?? 0, lectura: anyPostsConfigured(), ms: Date.now() - started };
}

/**
 * Mide las views de los vídeos publicados y verificados (tarea diaria):
 *  · a diario los de los últimos 35 días y los que tienen un bonus en juego;
 *  · una vez por semana los de hasta 120 días.
 * Agrupa los enlaces por red para hacer una sola ejecución de Apify por lote, en orden de prioridad, con varios lotes
 * a la vez (`parallel`, 3 por defecto). Si se marca alguno como retirado, avisa al creador (una vez por retirada).
 */
export async function measurePublishedVideos(opts: { max?: number; batch?: number; budgetMs?: number; pageSize?: number; parallel?: number } = {}) {
  const started = Date.now();
  const deadline = started + (opts.budgetMs ?? CRON_BUDGET_MS);
  const max = opts.max ?? 5000;
  const batch = opts.batch ?? 40;
  if (!anyPostsConfigured()) return { measured: 0, skipped: "sin CHARTEX_APP_ID/CHARTEX_APP_TOKEN (TikTok) ni APIFY_TOKEN (Instagram y YouTube)" };
  const admin = db();
  // Lo que toca medir lo decide SQL (videos_to_measure, G2): bonus en juego → diarios → semanales. Se lee entero, por
  // páginas (PostgREST corta en 1000), ANTES de medir: medir cambia views_measured_at y movería las páginas.
  const pageSize = opts.pageSize ?? 1000;
  const due: { id: string; published_url: string; priority: number }[] = [];
  for (let from = 0; due.length < max; from += pageSize) {
    const { data, error: listError } = await admin.rpc("videos_to_measure").range(from, from + pageSize - 1);
    if (listError) throw new Error(listError.message);
    due.push(...(data ?? []));
    if ((data ?? []).length < pageSize) break;
  }
  const items: { id: string; link: ParsedVideoLink }[] = [];
  // Vídeos de una red sin lector configurado (p. ej. Instagram sin APIFY_TOKEN): no se miden ni cuentan como «no encontrado».
  let unconfigured = 0;
  // Enlaces que no sabemos leer (N10, 06/12/2026): antes desaparecían sin contarse; ahora salen en el resultado de la
  // tarea (sin_leer) con unos ejemplos, para que se vean en el registro de tareas.
  const unreadable: string[] = [];
  const list = due.slice(0, max);
  // TikTok con la cuenta vinculada de ahora y no con el @ del enlace (L-V1): si cambió de usuario, Chartex daba error
  // para siempre y no se medían las views.
  const tiktokIds = list.filter((v) => v.published_url && parseVideoLink(v.published_url)?.platform === "tiktok").map((v) => v.id);
  const creators = tiktokIds.length ? await videoCreators(tiktokIds) : new Map<string, string>();
  const handles = creators.size ? await currentTikTokHandles([...creators.values()]) : new Map<string, string>();
  for (const v of list) {
    const parsed = v.published_url ? parseVideoLink(v.published_url) : null;
    const link = parsed?.platform === "tiktok" ? withAccountHandle(parsed, handles.get(creators.get(v.id) ?? "")) : parsed;
    if (link && postsConfigured(link.platform)) items.push({ id: v.id, link });
    else if (link) unconfigured++;
    else unreadable.push(v.id);
  }
  // Publicaciones de fotos que el lector no devuelve (A1): no son errores de la tarea ni «no encontradas».
  let photosUnread = 0;
  let measured = 0;
  let notFound = 0;
  let noViews = 0;
  let removed = 0;
  let errors = 0;
  let deferred = 0;
  const batches = priorityBatches(items, batch);
  let next = 0;
  // Cada trabajador toma el siguiente lote por orden de prioridad (los primeros lotes se lanzan a la vez).
  const measureBatch = async ({ platform, items: chunk }: (typeof batches)[number]) => {
    // Se para antes de agotar el tiempo de la función (#298): lo que falta se mide en la siguiente pasada.
    const left = deadline - Date.now();
    if (left < 45_000) {
      deferred += chunk.length;
      return;
    }
    let res: Map<string, PostStats>;
    try {
      res = await fetchPosts(platform, chunk.map((x) => x.link), { maxSecs: Math.floor((left - 30_000) / 1000) });
    } catch (e) {
      errors += chunk.length;
      reportError("measurePublishedVideos: lectura de la red", e, { platform, n: chunk.length });
      return;
    }
    for (const x of chunk) {
      const p: PostStats = res.get(x.link.url) ?? { found: false };
      // Error puntual de la red con este enlace: no se registra (no suma «no encontrado») y cuenta como error.
      if (measureOutcome(p) === "error") {
        if (x.link.kind === "photo" && p.error === CHARTEX_PHOTO_MISSING) {
          photosUnread++;
          // Ni Chartex ni Apify la leen (A1): pasados unos días desde que se publicó, aviso a Ritmya (una vez por vídeo)
          // para que anote las views a mano, en vez de seguir sin views para siempre sin que nadie lo sepa.
          const at = tiktokIdDate(x.link.externalId);
          if (at && Date.now() - at.getTime() >= PHOTO_UNREAD_ALERT_DAYS * 86_400_000) await notifyPhotoUnread(x.id);
          continue;
        }
        errors++;
        reportError("measurePublishedVideos: error de la red", new Error(p.error ?? "error"), { video: x.id });
        continue;
      }
      // Encontrado sin contador (#307): no es «no encontrado»; la medición se guarda sin views y el vídeo sigue publicado.
      const { data: r, error } = await admin.rpc("record_video_metrics", {
        p_video: x.id,
        p_found: p.found,
        p_views: p.views ?? null,
        p_likes: p.likes ?? null,
        p_comments: p.comments ?? null,
        p_shares: p.shares ?? null,
        p_source: "apify",
        p_raw: null,
        p_actor: null,
      });
      if (error) {
        errors++;
        reportError("record_video_metrics", error, { video: x.id });
        continue;
      }
      const outcome = measureOutcome(p);
      if (outcome === "not_found") notFound++;
      else if (outcome === "no_views") noViews++;
      else measured++;
      const rm = r as RemovedResult | null;
      if (rm?.removed) {
        removed++;
        await notifyPublicationRemoved(x.id, rm);
      }
    }
  };
  const worker = async () => {
    while (next < batches.length) await measureBatch(batches[next++]);
  };
  await Promise.all(Array.from({ length: Math.min(Math.max(1, opts.parallel ?? 3), batches.length) }, worker));
  return { due: due.length, measured, not_found: notFound, found_without_views: noViews, removed, errors, deferred, sin_lector: unconfigured, sin_leer: unreadable.length, sin_leer_ejemplos: unreadable.slice(0, 5), fotos_sin_leer: photosUnread, ms: Date.now() - started };
}

/**
 * Antes de un cobro (AD3 de la auditoría de Joan, 06/12/2026): vuelve a leer ya los vídeos cuyo dinero se va a cobrar
 * (movimientos disponibles sin cobro con vídeo) y apunta la lectura con record_video_metrics. Así:
 *  · un vídeo borrado o archivado suma «no encontrado» (y con dos, retirado) y creator_request_payout deja fuera su
 *    dinero con el mensaje de Joan;
 *  · uno marcado como retirado que vuelve a estar publicado pasa otra vez a verificado y se puede cobrar.
 * Los fallos de la red no cuentan (ni bloquean el cobro), pero si algo no se ha podido comprobar (sin lector, lectura
 * fallida o enlace que no sabemos leer) se avisa a Ritmya antes de que pague (AD3d). Nunca lanza: si algo falla, decide
 * lo que ya hay guardado.
 */
export async function recheckPublicationsBeforePayout(creatorId: string, opts: { maxSecs?: number } = {}): Promise<{ checked: number; missing: number; restored: number; unchecked: number }> {
  const out = { checked: 0, missing: 0, restored: 0, unchecked: 0 };
  // Lo que no se ha podido comprobar (AD3d): no retiene el cobro, pero se avisa a Ritmya al final.
  const why = new Set<string>();
  try {
    const admin = db();
    const { data: earnings, error } = await admin.from("earnings").select("video_id").eq("creator_id", creatorId).eq("status", "available").is("payout_id", null).not("video_id", "is", null).gt("amount_cents", 0);
    if (error) throw new Error(error.message);
    const ids = [...new Set((earnings ?? []).map((e) => e.video_id).filter((x): x is string => !!x))];
    if (!ids.length) return out;
    const { data: videos, error: vError } = await admin.from("campaign_videos").select("id, published_url, publication_status, missing_checks").in("id", ids).eq("status", "approved").in("publication_status", ["verified", "removed"]);
    if (vError) throw new Error(vError.message);
    // TikTok con su cuenta vinculada de ahora (L-V1).
    const handle = (await currentTikTokHandles([creatorId])).get(creatorId);
    const byPlatform = new Map<VideoPlatform, { id: string; status: string; missing: number; link: ParsedVideoLink }[]>();
    for (const v of videos ?? []) {
      const parsed = v.published_url ? parseVideoLink(v.published_url) : null;
      const link = parsed ? withAccountHandle(parsed, handle) : null;
      if (!link || !link.externalId) {
        out.unchecked++;
        why.add("hay enlaces que no sabemos leer automáticamente.");
        continue;
      }
      if (!postsConfigured(link.platform)) {
        out.unchecked++;
        why.add(link.platform === "tiktok" ? "falta la clave de Chartex (TikTok)." : "falta APIFY_TOKEN.");
        continue;
      }
      byPlatform.set(link.platform, [...(byPlatform.get(link.platform) ?? []), { id: v.id, status: v.publication_status ?? "", missing: Number(v.missing_checks ?? 0), link }]);
    }
    for (const [platform, list] of byPlatform) {
      let posts: Map<string, PostStats>;
      try {
        posts = await fetchPosts(platform, list.map((x) => x.link), { maxSecs: opts.maxSecs ?? 20 });
      } catch (e) {
        reportError("recheckPublicationsBeforePayout: lectura", e, { creatorId, platform });
        out.unchecked += list.length;
        why.add("la lectura de la red ha fallado.");
        continue;
      }
      for (const x of list) {
        const p = posts.get(x.link.url) ?? { found: false, error: "sin respuesta" };
        if (measureOutcome(p) === "error") {
          out.unchecked++;
          why.add("la red no ha devuelto algún vídeo ahora mismo.");
          continue;
        }
        // La segunda lectura fallida seguida marca el vídeo como retirado: desde aquí no (dos clics a «Pedir cobro» en un
        // minuto no son dos días sin verlo; auditoría post-Joan). Su dinero ya está retenido y la medición diaria decide.
        if (!p.found && x.missing > 0) continue;
        const { data: r, error: mError } = await admin.rpc("record_video_metrics", { p_video: x.id, p_found: p.found, p_views: p.views ?? null, p_likes: p.likes ?? null, p_comments: p.comments ?? null, p_shares: p.shares ?? null, p_source: "apify", p_raw: null, p_actor: null });
        if (mError) {
          reportError("recheckPublicationsBeforePayout: medición", mError, { video: x.id });
          continue;
        }
        out.checked++;
        if (!p.found) out.missing++;
        else if (x.status === "removed") out.restored++;
        const rm = r as RemovedResult | null;
        if (rm?.removed) await notifyPublicationRemoved(x.id, rm);
      }
    }
  } catch (e) {
    reportError("recheckPublicationsBeforePayout", e, { creatorId });
    why.add("no hemos podido leer sus vídeos.");
  }
  if (why.size) await notifyPayoutRecheckFailed(creatorId, [...why].join(" "));
  return out;
}

/**
 * Evalúa los bonus en juego (tarea diaria, después de medir). Avisa al creador UNA vez cuando llega al objetivo
 * ('reached', #297) y otra al cobrarlo ('granted'); cada aviso se reserva con sendOnce por si se relanza la tarea (y se reintenta si el correo falla).
 * Si la organización no tiene saldo para el bonus ('no_balance', #305) avisa una vez a Ritmya y a la organización.
 */
export async function evaluateBonuses(opts: { budgetMs?: number; pageSize?: number } = {}) {
  const started = Date.now();
  const deadline = started + (opts.budgetMs ?? CRON_BUDGET_MS);
  const admin = db();
  // Todos los bonus en juego, leídos ANTES de evaluar (evaluar cambia bonus_status y movería las páginas, G2), por
  // páginas (PostgREST corta en 1000). El orden lo decide SQL (bonuses_to_evaluate): primero los que se deciden hoy y
  // después por fecha base, así con la hora límite no se quedan siempre los mismos sin evaluar.
  const data = await fetchAll((from, to) => admin.rpc("bonuses_to_evaluate").range(from, to), opts.pageSize);
  const { bonus_day: bonusDay } = await getCampaignFlow();
  const counts: Record<string, number> = {};
  let errors = 0;
  let deferred = 0;
  for (const v of data) {
    // Se para antes de agotar el tiempo de la función: lo que falta se evalúa en la siguiente pasada.
    if (Date.now() > deadline - 15_000) {
      deferred++;
      continue;
    }
    const { data: r, error } = await admin.rpc("evaluate_video_bonus", { p_video: v.id, p_actor: null });
    if (error) {
      errors++;
      reportError("evaluate_video_bonus", error, { video: v.id });
      continue;
    }
    const res = r as { result: string; first?: boolean; org_id?: string; cents?: number; balance_cents?: number; charged?: boolean; reason?: string };
    counts[res.result] = (counts[res.result] ?? 0) + 1;
    // Bonus cargado a la organización en esta pasada: aviso del cargo y de la bolsa, como al pagar un vídeo (G6).
    if (res.charged) await notifyBonusCharge(v.campaign_id, res.cents ?? v.bonus_reserved_cents ?? 0, bonusDay);
    // Bonus anulado o perdido: aviso al creador una vez por vídeo y estado, con el motivo (G6). Sin aviso si se ha
    // dado de baja (no tiene a quién).
    if ((res.result === "void" || res.result === "missed") && res.reason !== "creator_deleted") {
      const result = res.result;
      await sendOnce(`bonus-${result}:${v.id}`, () => notifyBonusLost(v.id, v.campaign_id, v.creator_id, result));
      continue;
    }
    // Pasado el día del bonus sin views medidas: no se decide solo. Aviso a Ritmya una vez por vídeo (también
    // sale en la bandeja hasta que alguien anote las views).
    if (res.result === "waiting_measure") {
      await sendOnce(`bonus-unmeasured:${v.id}`, () => notifyBonusUnmeasured(v.campaign_id, v.id));
      continue;
    }
    const notice = bonusNotice(res);
    if (!notice) continue;
    if (notice === "no_balance") {
      await sendOnce(`bonus-no-balance:${v.id}`, () => notifyBonusWithoutBalance(v.campaign_id, v.id, res.cents ?? v.bonus_reserved_cents ?? 0, res.balance_cents ?? 0));
      continue;
    }
    await sendOnce(`bonus-${notice}:${v.id}`, async () => {
      const email = await userEmail(v.creator_id);
      if (!email) return true;
      const { data: c } = await admin.from("campaigns").select("name").eq("id", v.campaign_id).maybeSingle();
      const sent = await sendEmail(
        notice === "granted"
          ? simpleMail(email, `Bonus disponible · ${c?.name ?? "campaña"}`, `Tu vídeo en «${c?.name ?? "la campaña"}» ha superado su objetivo y sigue publicado a los ${bonusDay} días: tienes ${formatMoney(v.bonus_reserved_cents)} de bonus disponibles en Mi cartera.`, { label: "Ver mi cartera", href: `${siteUrl()}/app/creador/dinero` })
          : simpleMail(email, `¡Objetivo superado! · ${c?.name ?? "campaña"}`, `Tu vídeo en «${c?.name ?? "la campaña"}» ya tiene ${formatNumber(v.views)} views (objetivo ${formatNumber(v.bonus_target_views)}). Tienes un bonus de ${formatMoney(v.bonus_reserved_cents)} pendiente: se libera a los ${bonusDay} días de publicarlo si el vídeo sigue publicado.`, { label: "Ver mi cartera", href: `${siteUrl()}/app/creador/dinero` }),
      );
      return mailDone(sent);
    });
  }
  return { evaluated: data.length - deferred, deferred, errors, ...counts };
}

/** Bonus alcanzado sin saldo de la organización: aviso a Ritmya y a los responsables (una vez por vídeo). */
async function notifyBonusWithoutBalance(campaignId: string, videoId: string, cents: number, balanceCents: number): Promise<boolean> {
  const { data: c, error } = await db().from("campaigns").select("id, name, org_id").eq("id", campaignId).maybeSingle();
  if (error) throw new Error(error.message);
  if (!c) return true;
  const text = `Un vídeo de «${c.name}» ha superado su objetivo de views y tiene un bonus de ${formatMoney(cents)}, pero el saldo de la organización (${formatMoney(balanceCents)}) no llega. El bonus queda reservado y se cobra en cuanto haya saldo.`;
  // Ritmya y la organización por separado: si falla uno, solo ese se reintenta.
  const admins = await sendOnce(`bonus-no-balance:${videoId}:admins`, async () => await sendEachOnce(`bonus-no-balance:${videoId}:admins:mail`, (await adminRecipients()).map((to) => simpleMail(to, `Bonus sin saldo · ${c.name}`, `${text} Vídeo ${videoId}.`, { label: "Ver la campaña", href: `${siteUrl()}/app/admin/campanas/${c.id}` }))));
  // El aviso a la organización (panel + email) no se repite aunque falle algún correo: queda en la bandeja de correos.
  const org = await sendOnce(`bonus-no-balance:${videoId}:org`, async () => {
    // A la organización, en bruto, como en Saldo y facturas: el bonus con el % de la campaña, el saldo con el suyo.
    const [gross, balFmt] = await Promise.all([campaignMoney(campaignId, c.org_id), orgMoney(c.org_id)]);
    const orgText = `Un vídeo de «${c.name}» ha superado su objetivo de views y tiene un bonus de ${gross(cents)}, pero vuestro saldo (${balFmt(balanceCents)}) no llega. El bonus queda reservado y se cobra en cuanto haya saldo.`;
    await notifyOrg(c.org_id, `Bonus pendiente de saldo · ${c.name}`, `${orgText} Añade saldo para que el creador lo reciba.`, `/app/artista/dinero?org=${c.org_id}`, { kind: "budget", onlyOwners: true, wait: true });
    return true;
  });
  return admins && org;
}

/** Bonus en juego sin views medidas pasado su día: aviso a Ritmya (una vez por vídeo, ver evaluateBonuses). */
async function notifyBonusUnmeasured(campaignId: string, videoId: string): Promise<boolean> {
  const { data: c, error } = await db().from("campaigns").select("id, name").eq("id", campaignId).maybeSingle();
  if (error) throw new Error(error.message);
  if (!c) return true;
  return await sendEachOnce(`bonus-unmeasured:${videoId}:mail`, (await adminRecipients()).map((to) => simpleMail(to, `Bonus sin views medidas · ${c.name}`, `Un vídeo de «${c.name}» tiene un bonus en juego y ya ha pasado su día, pero no tenemos sus views medidas. El bonus no se decide hasta que anotes las views a mano en la campaña (o lo marques como retirado). Vídeo ${videoId}.`, { label: "Anotar views", href: `${siteUrl()}/app/admin/campanas/${c.id}` })));
}

/** Texto para el creador cuando su publicación está verificada pero la organización aún no tiene saldo para pagarla. */
export const PAYMENT_PENDING_TEXT = "El pago está pendiente: la organización tiene que añadir saldo y te llegará en cuanto lo haga.";

/**
 * Publicación verificada sin saldo de la organización (abono al publicar): aviso a la organización y a Ritmya,
 * una vez por vídeo. El pago se reintenta en las tareas programadas (payPendingPublications).
 */
export async function notifyPublicationWithoutBalance(videoId: string) {
  try {
    const key = `pub-no-balance:${videoId}`;
    await sendOnce(key, async () => {
      const admin = db();
      const { data: v, error: e1 } = await admin.from("campaign_videos").select("campaign_id, price_cents").eq("id", videoId).maybeSingle();
      const { data: c, error: e2 } = v ? await admin.from("campaigns").select("id, name, org_id").eq("id", v.campaign_id).maybeSingle() : { data: null, error: null };
      if (e1 || e2) throw new Error(e1?.message ?? e2?.message);
      if (!v || !c) return true;
      const text = `La publicación de un vídeo de «${c.name}» está verificada, pero el saldo de la organización no llega para pagar al creador (${formatMoney(v.price_cents)}). El pago queda pendiente y se hace en cuanto haya saldo.`;
      // Ritmya y la organización por separado: al reintentar, la parte que ya salió no se repite.
      const admins = await sendOnce(`${key}:admins`, async () => await sendEachOnce(`${key}:admins:mail`, (await adminRecipients()).map((to) => simpleMail(to, `Publicación sin saldo para pagar · ${c.name}`, `${text} Vídeo ${videoId}.`, { label: "Ver la campaña", href: `${siteUrl()}/app/admin/campanas/${c.id}` }))));
      const org = await sendOnce(`${key}:org`, async () => {
        // A la organización, el importe como lo ve ella (con su servicio dentro), como el resto de avisos.
        const orgFmt = await campaignMoney(c.id, c.org_id);
        const orgText = text.replace(`(${formatMoney(v.price_cents)})`, `(${orgFmt(v.price_cents)})`);
        await notifyOrg(c.org_id, `Pago pendiente de saldo · ${c.name}`, `${orgText} Añade saldo para que el creador lo reciba.`, `/app/artista/dinero?org=${c.org_id}`, { kind: "budget", onlyOwners: true, wait: true });
        return true;
      });
      return admins && org;
    });
  } catch (e) {
    reportError("notifyPublicationWithoutBalance", e, { videoId });
  }
}

/**
 * Paga las publicaciones verificadas que esperaban saldo de la organización (tareas programadas «publicaciones» y
 * «conciliacion»): verify_publication sobre el vídeo verificado reintenta el pago. Las que siguen sin saldo esperan.
 */
export async function payPendingPublications(opts: { limit?: number; deadline?: number } = {}) {
  const admin = db();
  // Hora límite compartida con el resto de la tarea (G4): se para con margen para lo que viene después.
  const deadline = opts.deadline ?? Date.now() + CRON_BUDGET_MS;
  const { data, error } = await admin
    .from("campaign_videos")
    .select("id, campaign_id, creator_id")
    .eq("status", "approved")
    // Un vídeo retirado de la red no se paga (G7): solo publicaciones verificadas.
    .eq("publication_status", "verified")
    .is("earning_id", null)
    .not("payment_pending_at", "is", null)
    // Primero los que llevan más tiempo sin intentarse (G3): una organización sin saldo no tapa a las demás.
    .order("payment_retry_at", { ascending: true, nullsFirst: true })
    .order("payment_pending_at", { ascending: true })
    .order("id", { ascending: true })
    .limit(opts.limit ?? 200);
  if (error) throw new Error(error.message);
  let paid = 0;
  let waiting = 0;
  let errors = 0;
  let deferred = 0;
  for (const v of data ?? []) {
    if (Date.now() > deadline - 15_000) {
      deferred++;
      continue;
    }
    const { data: r, error: e } = await admin.rpc("verify_publication", { p_video: v.id, p_actor: null, p_by: "system", p_ok: true, p_checks: null, p_note: null, p_published_at: null, p_expected_status: "verified" });
    if (e) {
      errors++;
      reportError("payPendingPublications", e, { video: v.id });
      continue;
    }
    const res = (r ?? {}) as { paid?: boolean; price_cents?: number };
    if (!res.paid) {
      waiting++;
      continue;
    }
    paid++;
    try {
      await notifyPublicationCharge(v.campaign_id, res.price_cents ?? 0, "system", { wait: true });
      const email = await userEmail(v.creator_id);
      const { data: c } = await admin.from("campaigns").select("name").eq("id", v.campaign_id).maybeSingle();
      // Lo que le ha llegado (11/11/2026): el movimiento de su saldo, ya sin la comisión de Ritmya.
      const { data: earned } = await admin.from("campaign_videos").select("earnings:earning_id(amount_cents)").eq("id", v.id).maybeSingle();
      const got = (earned?.earnings as { amount_cents?: number } | null)?.amount_cents ?? res.price_cents ?? 0;
      if (email) await sendEmail(simpleMail(email, `Pago recibido · ${c?.name ?? "campaña"}`, `Ya tienes en tu saldo el pago de tu vídeo publicado en «${c?.name ?? "la campaña"}» (${formatMoney(got)}).`, { label: "Ver mi cartera", href: `${siteUrl()}/app/creador/dinero` }));
    } catch (e2) {
      reportError("payPendingPublications: avisos", e2, { video: v.id });
    }
  }
  return { pending_payments: data?.length ?? 0, paid, waiting_balance: waiting, errors, deferred };
}

/** Avisa a la organización de que tiene un enlace que revisar a mano (una vez por enlace: verifyPublication). */
export async function notifyPublicationForReview(videoId: string, notes: string[], key?: string): Promise<boolean> {
  const admin = db();
  const { data: v, error: e1 } = await admin.from("campaign_videos").select("campaign_id").eq("id", videoId).maybeSingle();
  const { data: c, error: e2 } = v ? await admin.from("campaigns").select("id, name, org_id").eq("id", v.campaign_id).maybeSingle() : { data: null, error: null };
  if (e1 || e2) throw new Error(e1?.message ?? e2?.message);
  if (!c) return true;
  const text = `Un creador ha pegado el enlace de su vídeo publicado en «${c.name}» y no lo hemos podido comprobar del todo${notes.length ? `: ${notes.join(" ")}` : "."} Revísalo en la pestaña Vídeos.`;
  const href = `/app/artista/campanas/${c.id}?t=videos&estado=publicacion`;
  const done = await sendEachOnce(`${key ?? `pub-review:${videoId}`}:mail`, (await orgEmails(c.org_id)).map((to) => simpleMail(to, `Publicación por revisar · ${c.name}`, text, { label: "Revisar", href: `${siteUrl()}${href}` })));
  // Aviso en el panel (y su push) solo cuando queda hecho: si el correo falla se reintenta y no se repite.
  if (done) await notifyOrg(c.org_id, `Publicación por revisar · ${c.name}`, text, href, { kind: "video", email: false });
  return done;
}

/** Bonus cargado a la organización (objetivo alcanzado): aviso del cargo y de los umbrales de la bolsa (G6). */
async function notifyBonusCharge(campaignId: string, cents: number, bonusDay: number): Promise<void> {
  try {
    const { data: c, error } = await db().from("campaigns").select("name, org_id").eq("id", campaignId).maybeSingle();
    if (error) throw new Error(error.message);
    if (!c) return;
    const [budget, balance] = await Promise.all([campaignBudget(campaignId), orgBalance(c.org_id)]);
    const left = budget.budget_cents != null ? budget.budget_cents - budget.spent_cents : null;
    // En bruto, como notifyPublicationCharge: el cargo y el saldo ÷ 0,80 y lo que queda como la barra de la campaña.
    const [gross, balFmt, leftFmt] = await Promise.all([campaignMoney(campaignId, c.org_id), orgMoney(c.org_id), orgLeftMoney(campaignId)]);
    await notifyOrg(c.org_id, `Cargo de ${gross(cents)} · bonus por views en ${c.name}`, `Un vídeo de «${c.name}» ha superado su objetivo de views: ${gross(cents)} de bonus cargados a vuestro saldo (queda ${balFmt(balance)})${left != null ? ` y ${leftFmt(left)} en el presupuesto` : ""}. El creador lo recibe si el vídeo sigue publicado a los ${bonusDay} días; si no, se os devuelve.`, `/app/artista/campanas/${campaignId}?t=videos`, { kind: "charge", wait: true });
    await notifyBudgetThreshold(campaignId, c.org_id, c.name, budget, cents, { wait: true });
  } catch (e) {
    reportError("notifyBonusCharge", e, { campaignId });
  }
}

/** Bonus anulado o perdido: aviso al creador con el motivo (una vez por vídeo y estado, ver evaluateBonuses). */
async function notifyBonusLost(videoId: string, campaignId: string, creatorId: string, result: "void" | "missed"): Promise<boolean> {
  const email = await userEmail(creatorId);
  if (!email) return true;
  const admin = db();
  const [{ data: v, error: e1 }, { data: c, error: e2 }] = await Promise.all([
    admin.from("campaign_videos").select("bonus_note").eq("id", videoId).maybeSingle(),
    admin.from("campaigns").select("name").eq("id", campaignId).maybeSingle(),
  ]);
  if (e1 || e2) throw new Error(e1?.message ?? e2?.message);
  const name = c?.name ?? "la campaña";
  return mailDone(await sendEmail(simpleMail(email, `${result === "void" ? "Bonus anulado" : "Sin bonus"} · ${name}`, bonusLostText(result, name, v?.bonus_note), { label: "Mis vídeos", href: `${siteUrl()}/app/creador/videos` })));
}

/** Resultado de record_video_metrics que importa para el aviso de vídeo retirado. */
export type RemovedResult = { removed?: boolean; payment_dropped?: boolean; price_cents?: number | null; bonus_in_play?: boolean };

/**
 * Vídeo marcado como retirado de la red (medición o el admin, G6): aviso al creador, una vez por retirada (si se
 * restaura y se vuelve a retirar, avisa otra vez). Si se ha quitado un pago pendiente (G7), también a Ritmya.
 */
export async function notifyPublicationRemoved(videoId: string, r: RemovedResult): Promise<void> {
  try {
    const admin = db();
    const { data: v, error } = await admin.from("campaign_videos").select("removed_at, campaign_id, creator_id").eq("id", videoId).maybeSingle();
    if (error) throw new Error(error.message);
    if (!v) return;
    const key = `pub-removed:${videoId}:${v.removed_at ?? "-"}`;
    await sendOnce(key, async () => {
      const { data: c, error: e2 } = await admin.from("campaigns").select("name").eq("id", v.campaign_id).maybeSingle();
      if (e2) throw new Error(e2.message);
      const name = c?.name ?? "la campaña";
      const price = formatMoney(r.price_cents ?? 0);
      const creator = await sendOnce(`${key}:creator`, async () => {
        const email = await userEmail(v.creator_id);
        if (!email) return true;
        return mailDone(await sendEmail(simpleMail(email, `Vídeo retirado de la red · ${name}`, removedNoticeText({ campaign: name, paymentDropped: r.payment_dropped ? price : null, bonusInPlay: r.bonus_in_play }), { label: "Mis vídeos", href: `${siteUrl()}/app/creador/videos` })));
      });
      const admins =
        !r.payment_dropped ||
        (await sendOnce(`${key}:admins`, async () => await sendEachOnce(`${key}:admins:mail`, (await adminRecipients()).map((to) => simpleMail(to, `Publicación retirada con el pago pendiente · ${name}`, `Un vídeo de «${name}» se ha marcado como retirado de la red y su pago al creador (${price}) esperaba saldo de la organización: ese pago ya no se hará. Si el vídeo sigue publicado, restaura la publicación desde la campaña y se volverá a intentar. Vídeo ${videoId}.`, { label: "Ver la campaña", href: `${siteUrl()}/app/admin/campanas/${v.campaign_id}` })))));
      return creator && admins;
    });
  } catch (e) {
    reportError("notifyPublicationRemoved", e, { videoId });
  }
}
