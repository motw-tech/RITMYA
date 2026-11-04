import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { adminEmails, sendEmail, simpleMail } from "@/lib/email";
import { siteUrl } from "@/lib/env";
import { formatMoney, formatNumber } from "@/lib/pricing";
import { reportError, toJson } from "@/lib/db";
import { getCampaignFlow } from "@/lib/campaign-settings";
import { campaignHandles, checkPublication, measureOutcome, reviewNoticeKey, verifyNotice, type PostStats } from "@/lib/publication";
import { bonusNotice } from "@/lib/bonus";
import { instagramAudioId, parseVideoLink, tiktokMusicId, type ParsedVideoLink, type VideoPlatform } from "@/lib/video-links";
import { apifyConfigured, fetchPosts } from "@/lib/scraping/apify-posts";
import { notifyOrg, notifyPublicationCharge } from "@/lib/campaign-flow";
import { claimNotice } from "@/lib/cron/run";

/**
 * Vídeos publicados: verificación del enlace (#291), medición de views (#146, #117) y bonus a 30 días (#289).
 * Lo usan las tareas programadas (/api/cron/*) y la acción del creador al pegar el enlace. Todo lo que toca
 * dinero o estados pasa por funciones SQL transaccionales (verify_publication, record_video_metrics,
 * evaluate_video_bonus); aquí se leen las redes con Apify y se envían los avisos.
 */

const db = () => createAdminClient();

async function userEmail(id: string): Promise<string | null> {
  const { data } = await db().auth.admin.getUserById(id);
  return data?.user?.email ?? null;
}

async function orgEmails(orgId: string): Promise<string[]> {
  const { data } = await db().from("organization_members").select("email").eq("org_id", orgId).eq("status", "active");
  return (data ?? []).map((m) => m.email).filter(Boolean);
}

export type VerifyResult = { result: "verified" | "failed" | "review" | "waiting" | "skipped" | "error"; notes: string[] };

/**
 * Verifica automáticamente el enlace de un vídeo en estado "submitted". Si la red no da datos suficientes o hay
 * dudas, lo deja para revisión manual (la organización o el admin lo verifican desde la campaña).
 */
export async function verifyPublication(videoId: string, prefetched?: PostStats): Promise<VerifyResult> {
  const r = await checkPublicationLink(videoId, prefetched);
  // Lo que sigue pendiente no se vuelve a intentar enseguida (#298): en revisión manual, cada 3 días; esperando a
  // que la red lo muestre o con error de Apify, en 6 h. Así no bloquea a los enlaces nuevos ni se paga Apify en bucle.
  const retryH = r.result === "review" ? 72 : r.result === "waiting" || r.result === "error" ? 6 : null;
  if (retryH != null) await deferCheck(videoId, retryH);
  // Revisión manual (#326): la organización recibe UN aviso por enlace, salga al pegarlo, en la tarea diaria o al
  // volver a comprobarlo.
  if (verifyNotice(r.result) === "org_review") {
    try {
      const { data: v } = await db().from("campaign_videos").select("publication_submitted_at").eq("id", videoId).maybeSingle();
      if (await claimNotice(reviewNoticeKey(videoId, v?.publication_submitted_at ?? null))) await notifyPublicationForReview(videoId, r.notes);
    } catch (e) {
      reportError("verifyPublication: aviso de revisión", e, { videoId });
    }
  }
  return r;
}

/** Deja el enlace en revisión manual con el motivo (lo cuentan «Te toca» y los contadores de los paneles, #326). */
async function markForReview(videoId: string, notes: string[], checks?: ReturnType<typeof toJson>) {
  const { error } = await db()
    .from("campaign_videos")
    .update({ verification: checks ?? toJson({ manual: true, notes, auto: false, at: new Date().toISOString() }), verification_note: notes.join(" ") || null })
    .eq("id", videoId)
    .eq("publication_status", "submitted");
  if (error) reportError("verifyPublication: revisión manual", error, { videoId });
}

async function deferCheck(videoId: string, hours: number) {
  const { error } = await db().from("campaign_videos").update({ publication_check_after: new Date(Date.now() + hours * 3_600_000).toISOString() }).eq("id", videoId).eq("publication_status", "submitted");
  if (error) reportError("verifyPublication: siguiente intento", error, { videoId });
}

async function checkPublicationLink(videoId: string, prefetched?: PostStats): Promise<VerifyResult> {
  const admin = db();
  const { data: v } = await admin
    .from("campaign_videos")
    .select("id, campaign_id, creator_id, application_id, status, publication_status, published_url, platform, decided_at, publish_deadline_at, publication_submitted_at")
    .eq("id", videoId)
    .maybeSingle();
  if (!v || v.status !== "approved" || v.publication_status !== "submitted" || !v.published_url) return { result: "skipped", notes: [] };
  const flow = await getCampaignFlow();
  if (!flow.auto_verify || !apifyConfigured()) {
    const notes = ["Verificación automática desactivada: revisión manual."];
    await markForReview(v.id, notes);
    return { result: "review", notes };
  }
  const link = parseVideoLink(v.published_url);
  if (!link) {
    const notes = ["Enlace que no sabemos leer: revisión manual."];
    await markForReview(v.id, notes);
    return { result: "review", notes };
  }

  let post: PostStats;
  try {
    post = prefetched ?? (await fetchPosts(link.platform, [link])).get(link.url) ?? { found: false };
  } catch (e) {
    reportError("verifyPublication: Apify", e, { videoId });
    return { result: "error", notes: ["No hemos podido leer la red ahora mismo."] };
  }
  // Error puntual de la red con este enlace: no es «no encontrado»; se reintenta más tarde.
  if (!post.found && post.error) {
    reportError("verifyPublication: error de la red", new Error(post.error), { videoId });
    return { result: "error", notes: ["No hemos podido leer la red ahora mismo."] };
  }
  // Recién publicado: la red puede tardar en mostrarlo. Se reintenta en la siguiente pasada.
  const submittedAgoH = v.publication_submitted_at ? (Date.now() - new Date(v.publication_submitted_at).getTime()) / 3_600_000 : 99;
  if (!post.found && submittedAgoH < 24) return { result: "waiting", notes: ["Todavía no vemos el vídeo publicado."] };

  const [{ data: c }, { data: accounts }] = await Promise.all([
    admin.from("campaigns").select("id, name, org_id, sound_url, song_title, hashtags").eq("id", v.campaign_id).maybeSingle(),
    admin.from("creator_accounts").select("handle, platform, link_status").eq("creator_id", v.creator_id).eq("platform", link.platform),
  ]);
  // Solo vale la cuenta con la que se aceptó la propuesta, aunque después se vincule otra (#328).
  const { data: app } = v.application_id ? await admin.from("campaign_applications").select("account_handle").eq("id", v.application_id).maybeSingle() : { data: null };
  if (!c) return { result: "skipped", notes: [] };
  const verdict = checkPublication(post, {
    platform: link.platform,
    linkedHandles: campaignHandles(accounts ?? [], app?.account_handle ?? null),
    requiredHashtags: c.hashtags ?? [],
    soundId: link.platform === "tiktok" ? tiktokMusicId(c.sound_url) : link.platform === "instagram" ? instagramAudioId(c.sound_url) : null,
    songTitle: c.song_title,
    approvedAt: new Date(v.decided_at ?? Date.now()),
    deadline: v.publish_deadline_at ? new Date(v.publish_deadline_at) : null,
    graceHours: flow.publish_grace_hours,
  });
  const checks = toJson({ ...verdict.checks, notes: verdict.notes, handle: post.handle ?? null, views: post.views ?? null, published_at: post.publishedAt?.toISOString() ?? null, auto: true, at: new Date().toISOString() });

  if (verdict.verdict === "review") {
    // Se guarda el resultado para que quien revise vea qué no se ha podido comprobar.
    await markForReview(v.id, verdict.notes, checks);
    return { result: "review", notes: verdict.notes };
  }

  const ok = verdict.verdict === "verified";
  const { data, error } = await admin.rpc("verify_publication", {
    p_video: v.id,
    p_actor: null,
    p_by: "system",
    p_ok: ok,
    p_checks: checks,
    p_note: ok ? null : verdict.notes.join(" "),
    p_published_at: post.publishedAt?.toISOString() ?? null,
  });
  if (error) {
    reportError("verifyPublication: rpc", error, { videoId });
    return { result: "error", notes: [error.message] };
  }
  // Con pay_on = 'publication' verificar = cargar: aviso del cargo y de la bolsa a la organización (#304).
  const r = (data ?? {}) as { paid?: boolean; price_cents?: number; no_balance?: boolean };
  const paid = !!r.paid;
  if (ok && paid) {
    try {
      await notifyPublicationCharge(v.campaign_id, r.price_cents ?? 0, "system", { wait: true });
    } catch (e) {
      reportError("verifyPublication: aviso del cargo", e, { videoId });
    }
  }
  // Verificada pero sin saldo de la organización: el pago queda pendiente (aviso a la organización y a Viralizamos, una vez).
  if (ok && r.no_balance) await notifyPublicationWithoutBalance(v.id);
  if (ok && post.views != null) {
    const { error: mError } = await admin.rpc("record_video_metrics", { p_video: v.id, p_found: true, p_views: post.views, p_likes: post.likes ?? null, p_comments: post.comments ?? null, p_shares: post.shares ?? null, p_source: "apify", p_raw: null, p_actor: null });
    if (mError) reportError("verifyPublication: primera medición", mError, { videoId });
  }
  const email = await userEmail(v.creator_id);
  if (email) {
    await sendEmail(
      ok
        ? simpleMail(email, `Publicación verificada · ${c.name}`, `Hemos comprobado tu vídeo publicado en «${c.name}». ¡Todo correcto!${paid ? " El pago ya está en tu saldo." : r.no_balance ? ` ${PAYMENT_PENDING_TEXT}` : ""} Seguiremos sus views durante ${flow.bonus_day} días.`, { label: "Mis vídeos", href: `${siteUrl()}/app/creador/videos` })
        : simpleMail(email, `Revisa tu publicación · ${c.name}`, `Tu vídeo publicado en «${c.name}» no cumple lo que pide la campaña: ${verdict.notes.join(" ")} Corrígelo y pega el enlace de nuevo desde Mis vídeos.`, { label: "Mis vídeos", href: `${siteUrl()}/app/creador/videos` }),
    );
  }
  return { result: ok ? "verified" : "failed", notes: verdict.notes };
}

/** Presupuesto de tiempo de una tarea programada: la función tiene maxDuration = 300 s (#298). */
const CRON_BUDGET_MS = 240_000;

/**
 * Verifica los enlaces pendientes (tarea programada, #298): primero los que nunca se han intentado y después por
 * fecha de siguiente intento (los de revisión manual esperan 3 días y no bloquean a los nuevos). Agrupa los
 * enlaces por red en una sola ejecución de Apify por lote y se para antes de agotar el tiempo de la función:
 * lo que no cabe queda para la siguiente pasada.
 */
export async function verifyPendingPublications(opts: { limit?: number; batch?: number; budgetMs?: number } = {}) {
  const started = Date.now();
  const budget = opts.budgetMs ?? CRON_BUDGET_MS;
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
  const auto = flow.auto_verify && apifyConfigured();

  // Lotes: por red, hasta `batch` enlaces con id en una ejecución; los cortos sin id, de uno en uno.
  const groups = new Map<VideoPlatform, { id: string; link: ParsedVideoLink }[]>();
  const chunks: { platform: VideoPlatform | null; items: { id: string; link: ParsedVideoLink | null }[] }[] = [];
  for (const v of data ?? []) {
    const link = auto && v.published_url ? parseVideoLink(v.published_url) : null;
    if (!link) chunks.push({ platform: null, items: [{ id: v.id, link: null }] });
    else groups.set(link.platform, [...(groups.get(link.platform) ?? []), { id: v.id, link }]);
  }
  for (const [platform, list] of groups) {
    const full = list.filter((x) => x.link.externalId);
    for (let i = 0; i < full.length; i += batch) chunks.push({ platform, items: full.slice(i, i + batch) });
    for (const x of list.filter((y) => !y.link.externalId)) chunks.push({ platform, items: [x] });
  }

  let deferred = 0;
  for (const chunk of chunks) {
    const left = budget - (Date.now() - started);
    if (left < 45_000) {
      deferred += chunk.items.length;
      continue;
    }
    if (!chunk.platform) {
      // Sin verificación automática o enlace que no sabemos leer: revisión manual (sin llamar a Apify).
      for (const x of chunk.items) count(await verifyPublication(x.id));
      continue;
    }
    let posts: Map<string, PostStats> | null = null;
    try {
      posts = await fetchPosts(chunk.platform, chunk.items.map((x) => x.link!), { maxSecs: Math.floor((left - 30_000) / 1000) });
    } catch (e) {
      reportError("verifyPendingPublications: Apify", e, { platform: chunk.platform, n: chunk.items.length });
    }
    for (const x of chunk.items) {
      if (!posts) {
        count({ result: "error", notes: [] });
        await deferCheck(x.id, 6);
        continue;
      }
      count(await verifyPublication(x.id, posts.get(x.link!.url) ?? { found: false }));
    }
  }
  // errors: lo que lee el registro de tareas (itemErrors) para marcar la ejecución «con errores» (#313).
  return { checked: (data?.length ?? 0) - deferred, deferred, ...counts, errors: counts.error ?? 0, apify: apifyConfigured(), ms: Date.now() - started };
}

/**
 * Mide las views de los vídeos publicados y verificados (tarea diaria):
 *  · a diario los de los últimos 35 días y los que tienen un bonus en juego;
 *  · una vez por semana los de hasta 120 días.
 * Agrupa los enlaces por red para hacer una sola ejecución de Apify por lote.
 */
export async function measurePublishedVideos(opts: { max?: number; batch?: number; budgetMs?: number } = {}) {
  const started = Date.now();
  const budget = opts.budgetMs ?? CRON_BUDGET_MS;
  const max = opts.max ?? 400;
  const batch = opts.batch ?? 40;
  if (!apifyConfigured()) return { measured: 0, skipped: "sin APIFY_TOKEN" };
  const admin = db();
  const since = new Date(Date.now() - 120 * 86_400_000).toISOString();
  const { data, error: listError } = await admin
    .from("campaign_videos")
    .select("id, published_url, published_at, verified_at, views_measured_at, bonus_status")
    .eq("status", "approved")
    .eq("publication_status", "verified")
    .gte("published_at", since)
    .order("views_measured_at", { ascending: true, nullsFirst: true })
    .limit(2000);
  if (listError) throw new Error(listError.message);
  const now = Date.now();
  const due = (data ?? []).filter((v) => {
    const pub = new Date(v.published_at ?? v.verified_at ?? 0).getTime();
    const last = v.views_measured_at ? new Date(v.views_measured_at).getTime() : 0;
    const daily = now - pub < 35 * 86_400_000 || v.bonus_status === "reserved" || v.bonus_status === "pending";
    return now - last > (daily ? 20 : 7 * 24) * 3_600_000;
  }).slice(0, max);

  const groups = new Map<VideoPlatform, { id: string; link: ParsedVideoLink }[]>();
  for (const v of due) {
    const link = v.published_url ? parseVideoLink(v.published_url) : null;
    if (!link) continue;
    groups.set(link.platform, [...(groups.get(link.platform) ?? []), { id: v.id, link }]);
  }
  let measured = 0;
  let notFound = 0;
  let noViews = 0;
  let removed = 0;
  let errors = 0;
  let deferred = 0;
  for (const [platform, list] of groups) {
    // Los enlaces cortos sin id van de uno en uno (si no, no se pueden emparejar con lo que devuelve la red).
    const chunks: (typeof list)[] = [];
    const short = list.filter((x) => !x.link.externalId);
    const full = list.filter((x) => x.link.externalId);
    for (let i = 0; i < full.length; i += batch) chunks.push(full.slice(i, i + batch));
    for (const s of short) chunks.push([s]);
    for (const chunk of chunks) {
      // Se para antes de agotar el tiempo de la función (#298): lo que falta se mide en la siguiente pasada.
      const left = budget - (Date.now() - started);
      if (left < 45_000) {
        deferred += chunk.length;
        continue;
      }
      let res: Map<string, PostStats>;
      try {
        res = await fetchPosts(platform, chunk.map((x) => x.link), { maxSecs: Math.floor((left - 30_000) / 1000) });
      } catch (e) {
        errors += chunk.length;
        reportError("measurePublishedVideos: Apify", e, { platform, n: chunk.length });
        continue;
      }
      for (const x of chunk) {
        const p: PostStats = res.get(x.link.url) ?? { found: false };
        // Error puntual de la red con este enlace: no se registra (no suma «no encontrado») y cuenta como error.
        if (measureOutcome(p) === "error") {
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
        if ((r as { removed?: boolean } | null)?.removed) removed++;
      }
    }
  }
  return { due: due.length, measured, not_found: notFound, found_without_views: noViews, removed, errors, deferred, ms: Date.now() - started };
}

/**
 * Evalúa los bonus en juego (tarea diaria, después de medir). Avisa al creador UNA vez cuando llega al objetivo
 * ('reached', #297) y otra al cobrarlo ('granted'); cada aviso se reserva con claimNotice por si se relanza la tarea.
 * Si la organización no tiene saldo para el bonus ('no_balance', #305) avisa una vez a Viralizamos y a la organización.
 */
export async function evaluateBonuses() {
  const admin = db();
  const { data, error: listError } = await admin.from("campaign_videos").select("id, campaign_id, creator_id, bonus_reserved_cents, bonus_target_views, views").in("bonus_status", ["reserved", "pending"]).limit(2000);
  if (listError) throw new Error(listError.message);
  const { bonus_day: bonusDay } = await getCampaignFlow();
  const counts: Record<string, number> = {};
  let errors = 0;
  for (const v of data ?? []) {
    const { data: r, error } = await admin.rpc("evaluate_video_bonus", { p_video: v.id, p_actor: null });
    if (error) {
      errors++;
      reportError("evaluate_video_bonus", error, { video: v.id });
      continue;
    }
    const res = r as { result: string; first?: boolean; org_id?: string; cents?: number; balance_cents?: number };
    counts[res.result] = (counts[res.result] ?? 0) + 1;
    // Pasado el día del bonus sin views medidas: no se decide solo. Aviso a Viralizamos una vez por vídeo (también
    // sale en la bandeja hasta que alguien anote las views).
    if (res.result === "waiting_measure") {
      if (await claimNotice(`bonus-unmeasured:${v.id}`)) await notifyBonusUnmeasured(v.campaign_id, v.id);
      continue;
    }
    const notice = bonusNotice(res);
    if (!notice) continue;
    if (notice === "no_balance") {
      if (await claimNotice(`bonus-no-balance:${v.id}`)) await notifyBonusWithoutBalance(v.campaign_id, v.id, res.cents ?? v.bonus_reserved_cents ?? 0, res.balance_cents ?? 0);
      continue;
    }
    if (!(await claimNotice(`bonus-${notice}:${v.id}`))) continue;
    const email = await userEmail(v.creator_id);
    const { data: c } = await admin.from("campaigns").select("name").eq("id", v.campaign_id).maybeSingle();
    if (email) {
      await sendEmail(
        notice === "granted"
          ? simpleMail(email, `Bonus disponible · ${c?.name ?? "campaña"}`, `Tu vídeo en «${c?.name ?? "la campaña"}» ha superado su objetivo y sigue publicado a los ${bonusDay} días: tienes ${formatMoney(v.bonus_reserved_cents)} de bonus disponibles en Mi dinero.`, { label: "Ver mi dinero", href: `${siteUrl()}/app/creador/dinero` })
          : simpleMail(email, `¡Objetivo superado! · ${c?.name ?? "campaña"}`, `Tu vídeo en «${c?.name ?? "la campaña"}» ya tiene ${formatNumber(v.views)} views (objetivo ${formatNumber(v.bonus_target_views)}). Tienes un bonus de ${formatMoney(v.bonus_reserved_cents)} pendiente: se libera a los ${bonusDay} días de publicarlo si el vídeo sigue publicado.`, { label: "Ver mi dinero", href: `${siteUrl()}/app/creador/dinero` }),
      );
    }
  }
  return { evaluated: data?.length ?? 0, errors, ...counts };
}

/** Bonus alcanzado sin saldo de la organización: aviso a Viralizamos y a los responsables (una vez por vídeo). */
async function notifyBonusWithoutBalance(campaignId: string, videoId: string, cents: number, balanceCents: number) {
  const { data: c } = await db().from("campaigns").select("id, name, org_id").eq("id", campaignId).maybeSingle();
  if (!c) return;
  const text = `Un vídeo de «${c.name}» ha superado su objetivo de views y tiene un bonus de ${formatMoney(cents)}, pero el saldo de la organización (${formatMoney(balanceCents)}) no llega. El bonus queda reservado y se cobra en cuanto haya saldo.`;
  for (const to of adminEmails()) await sendEmail(simpleMail(to, `Bonus sin saldo · ${c.name}`, `${text} Vídeo ${videoId}.`, { label: "Ver la campaña", href: `${siteUrl()}/app/admin/campanas/${c.id}` }));
  try {
    await notifyOrg(c.org_id, `Bonus pendiente de saldo · ${c.name}`, `${text} Añade saldo para que el creador lo reciba.`, `/app/artista/dinero`, { kind: "budget", onlyOwners: true, wait: true });
  } catch (e) {
    reportError("notifyBonusWithoutBalance", e, { campaignId, videoId });
  }
}

/** Bonus en juego sin views medidas pasado su día: aviso a Viralizamos (una vez por vídeo, ver evaluateBonuses). */
async function notifyBonusUnmeasured(campaignId: string, videoId: string) {
  const { data: c } = await db().from("campaigns").select("id, name").eq("id", campaignId).maybeSingle();
  if (!c) return;
  for (const to of adminEmails()) {
    await sendEmail(simpleMail(to, `Bonus sin views medidas · ${c.name}`, `Un vídeo de «${c.name}» tiene un bonus en juego y ya ha pasado su día, pero no tenemos sus views medidas. El bonus no se decide hasta que anotes las views a mano en la campaña (o lo marques como retirado). Vídeo ${videoId}.`, { label: "Anotar views", href: `${siteUrl()}/app/admin/campanas/${c.id}` }));
  }
}

/** Texto para el creador cuando su publicación está verificada pero la organización aún no tiene saldo para pagarla. */
export const PAYMENT_PENDING_TEXT = "El pago está pendiente: la organización tiene que añadir saldo y te llegará en cuanto lo haga.";

/**
 * Publicación verificada sin saldo de la organización (abono al publicar): aviso a la organización y a Viralizamos,
 * una vez por vídeo. El pago se reintenta en las tareas programadas (payPendingPublications).
 */
export async function notifyPublicationWithoutBalance(videoId: string) {
  try {
    if (!(await claimNotice(`pub-no-balance:${videoId}`))) return;
    const admin = db();
    const { data: v } = await admin.from("campaign_videos").select("campaign_id, price_cents").eq("id", videoId).maybeSingle();
    const { data: c } = v ? await admin.from("campaigns").select("id, name, org_id").eq("id", v.campaign_id).maybeSingle() : { data: null };
    if (!v || !c) return;
    const text = `La publicación de un vídeo de «${c.name}» está verificada, pero el saldo de la organización no llega para pagar al creador (${formatMoney(v.price_cents)}). El pago queda pendiente y se hace en cuanto haya saldo.`;
    for (const to of adminEmails()) await sendEmail(simpleMail(to, `Publicación sin saldo para pagar · ${c.name}`, `${text} Vídeo ${videoId}.`, { label: "Ver la campaña", href: `${siteUrl()}/app/admin/campanas/${c.id}` }));
    await notifyOrg(c.org_id, `Pago pendiente de saldo · ${c.name}`, `${text} Añade saldo para que el creador lo reciba.`, `/app/artista/dinero`, { kind: "budget", onlyOwners: true, wait: true });
  } catch (e) {
    reportError("notifyPublicationWithoutBalance", e, { videoId });
  }
}

/**
 * Paga las publicaciones verificadas que esperaban saldo de la organización (tareas programadas «publicaciones» y
 * «conciliacion»): verify_publication sobre el vídeo verificado reintenta el pago. Las que siguen sin saldo esperan.
 */
export async function payPendingPublications(opts: { limit?: number } = {}) {
  const admin = db();
  const { data, error } = await admin
    .from("campaign_videos")
    .select("id, campaign_id, creator_id")
    .eq("status", "approved")
    .is("earning_id", null)
    .not("payment_pending_at", "is", null)
    .order("payment_pending_at", { ascending: true })
    .limit(opts.limit ?? 200);
  if (error) throw new Error(error.message);
  let paid = 0;
  let waiting = 0;
  let errors = 0;
  for (const v of data ?? []) {
    const { data: r, error: e } = await admin.rpc("verify_publication", { p_video: v.id, p_actor: null, p_by: "system", p_ok: true, p_checks: null, p_note: null, p_published_at: null });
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
      if (email) await sendEmail(simpleMail(email, `Pago recibido · ${c?.name ?? "campaña"}`, `Ya tienes en tu saldo el pago de tu vídeo publicado en «${c?.name ?? "la campaña"}» (${formatMoney(res.price_cents ?? 0)}).`, { label: "Ver mi dinero", href: `${siteUrl()}/app/creador/dinero` }));
    } catch (e2) {
      reportError("payPendingPublications: avisos", e2, { video: v.id });
    }
  }
  return { pending_payments: data?.length ?? 0, paid, waiting_balance: waiting, errors };
}

/** Avisa a la organización de que tiene un enlace que revisar a mano (una vez por enlace: verifyPublication). */
export async function notifyPublicationForReview(videoId: string, notes: string[]) {
  const admin = db();
  const { data: v } = await admin.from("campaign_videos").select("campaign_id").eq("id", videoId).maybeSingle();
  const { data: c } = v ? await admin.from("campaigns").select("id, name, org_id").eq("id", v.campaign_id).maybeSingle() : { data: null };
  if (!c) return;
  for (const to of await orgEmails(c.org_id)) {
    await sendEmail(simpleMail(to, `Publicación por revisar · ${c.name}`, `Un creador ha pegado el enlace de su vídeo publicado en «${c.name}» y no lo hemos podido comprobar del todo${notes.length ? `: ${notes.join(" ")}` : "."} Revísalo en la pestaña Vídeos.`, { label: "Revisar", href: `${siteUrl()}/app/artista/campanas/${c.id}?t=videos&estado=publicacion` }));
  }
}
