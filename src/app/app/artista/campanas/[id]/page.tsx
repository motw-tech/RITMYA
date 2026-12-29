import { Suspense } from "react";
import Link from "next/link";
import { CampaignServiceBadges, CampaignFormatBadges } from "@/components/app/campaign/CampaignTypeBadge";
import { campaignBandFormats, formatLabel, pricingFormat, rangeText } from "@/lib/campaign-formats";
import { MIN_PRICE_CENTS, tierRangeCents } from "@/lib/cpm-tiers";
import { campaignServices, SERVICE_INFO, SERVICE_KEYS } from "@/lib/campaign-services";
import { notFound } from "next/navigation";
import { Notice, Panel, SectionTitle } from "@/components/app/creator/ui";
import { CampaignCover } from "@/components/app/creator/CampaignCover";
import { Icon, type IconName } from "@/components/app/icons";
import { ClientTabs, TabLink, TabPanel } from "@/components/app/ClientTabs";
import { isAppRequest, requestDownloads } from "@/lib/in-app";
import { campaignFormats, FORMAT_INFO, type Format } from "@/lib/campaign-formats";
import { FormatIcon } from "@/components/app/FormatIcon";
import { nicheLabel } from "@/lib/niches";
import { requireRole } from "@/lib/auth";
import { getMyOrg, getOrgForCampaign } from "@/lib/orgs";
import { CAMPAIGN_STATUS } from "@/lib/org-types";
import { applicationStatusOf, VIDEO_STATUS, campaignBar, campaignSpentShownCents, deliveryLabel, toOrgGross, toOrgPrice, toOrgRange, videoPrice } from "@/lib/economics";
import { campaignBudget, orgFreeBalance } from "@/lib/campaign-flow";
import { countsForMax, maxVideosFor } from "@/lib/creator/rules";
import { acceptBudgetProblem, bonusPoolLeft, budgetUsedCents, campaignEditMode, campaignOpenForCreators, canApproveVideo, videoDue, canExtendBudget, canRequestChanges, canReverseApproval, fitPhrase, isOverdue, memberCan, overdueExit, upcomingPrizeReserveCents, videosThatFit } from "@/lib/campaign-rules";
import { bonusCents } from "@/lib/bonus";
import { campaignPrizeInfo } from "@/lib/prize-data";
import { PrizeBoard } from "@/components/app/PrizeBoard";
import { getCommissions, getPricingParams } from "@/lib/config";
import { todayMadrid } from "@/lib/creator/rules";
import { FIELD_LABEL, maxCampaignEnd, parseFormatBriefs, tagsText, type ChangeField } from "@/lib/campaign-form";
import { targetText } from "@/lib/campaign-target";
import { AUDIENCE_COUNTRIES, cpmMedianFor, formatMoney, formatNumber, proposalRangeFor } from "@/lib/pricing";
import { formatDateEs, formatDateTimeEs, withinDays } from "@/lib/dates";
import { primaryAccount } from "@/lib/creators";
import { ageFromBirthDate } from "@/lib/creator/demographics";
import { createAdminClient } from "@/lib/supabase/admin";
import type { CreatorAccount, VideoStatus } from "@/lib/database.types";
import { AppExtendBudget, Decide, ExtendBudget } from "./Decide";
import { AppAudioViews } from "./AppAudioViews";
import { BoostCode, CreatorTools, ProposalDecision, ReverseApproval, VideoDecision } from "./Review";
import { ReportButton } from "@/components/app/ReportButton";
import { CampaignPerformance } from "@/components/app/CampaignPerformance";
import { PublicationPanel } from "@/components/app/PublicationPanel";
import { reviewLink, videoStage, type PublicationStatus } from "@/lib/publication";
import { getCampaignFlow } from "@/lib/campaign-settings";
import { counterExpired } from "@/lib/campaign-flow-limits";
import { fetchAll, inChunks } from "@/lib/paginate";
import { after } from "next/server";
import { reportError } from "@/lib/db";
import { campaignServicePct } from "@/lib/campaign-service";
import { SOUND_NOT_RESOLVED } from "@/lib/campaign-publish-rules";
import { isShortTikTok } from "@/lib/scraping/short-links";
import { profileSummaryText, summarizeTikTokProfile, type ProfileSummary } from "@/lib/profile-summary";
import { deciderName, deciderOf } from "@/lib/decided-by";
import { isCollabStage, isCollabType, stageClock } from "@/lib/collab";
import { CollabReview, type CollabReviewStep } from "./CollabReview";

type Tab = "propuestas" | "creadores" | "videos" | "dinero";
/** % del bonus por vídeo de las campañas del sistema anterior (el de siempre: ya no está en Parámetros). */
const LEGACY_BONUS_PCT = 30;

const TABS: { key: Tab; label: string; icon: IconName; countLabel: string }[] = [
  { key: "propuestas", label: "Propuestas", icon: "referrals", countLabel: "pendientes" },
  { key: "creadores", label: "Creadores dentro", icon: "user", countLabel: "dentro" },
  { key: "videos", label: "Vídeos", icon: "videos", countLabel: "por revisar" },
  { key: "dinero", label: "Dinero por creador", icon: "money", countLabel: "" },
];
const PAGE = 25;
// Vídeos de la pestaña: todos los estados (sin subfiltros desde el 05/12/2026).
const VIDEO_FILTER: { key: string; statuses: VideoStatus[]; pub?: PublicationStatus[]; review?: boolean } = { key: "todos", statuses: ["submitted", "changes_requested", "approved", "rejected", "cancelled"] };

/** «Ver en TikTok / Instagram / YouTube» según el dominio del enlace (#253). */
function platformOf(url: string): { label: string; icon: IconName } {
  if (/tiktok\.com/i.test(url)) return { label: "Ver en TikTok", icon: "tiktok" };
  if (/instagram\.com/i.test(url)) return { label: "Ver en Instagram", icon: "instagram" };
  if (/youtu\.?be/i.test(url)) return { label: "Ver en YouTube", icon: "youtube" };
  return { label: "Ver vídeo", icon: "external" };
}

export default async function ArtistCampaignDetail({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ t?: string; estado?: string; creador?: string; p?: string; creada?: string; ampliar?: string; sound?: string }> }) {
  const [s, { id }, sp, inApp, downloads] = await Promise.all([requireRole("artist"), params, searchParams, isAppRequest(), requestDownloads()]);
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  // Auditoría 14/11/2026: campañas, propuestas y vídeos guardan importes en neto; el artista ya no los lee con su sesión
  // (RLS) sino aquí, en el servidor, y la campaña se valida contra su organización antes de pintar nada.
  const supabase = createAdminClient();
  // La organización sale de la campaña (los enlaces de los emails abren aunque no sea la activa) (#147). La campaña,
  // los vídeos y lo demás que se lee con RLS se piden a la vez y la campaña se valida después contra la organización.
  // Listas completas paginando con .range() (#auditoría I9): PostgREST corta a 1000 filas sin avisar. Desempate por id.
  // Velocidad en la app (11/12/2026): todo lo que solo depende del id (la página de vídeos, la bolsa, el % de servicio,
  // los parámetros de precio) va en esta misma tanda, y lo que depende de la organización o de la campaña se encadena a
  // su promesa en vez de esperar a la tanda entera. Antes eran 5 viajes seguidos a la base de datos; ahora 2 o 3.
  const creatorFilter = sp.creador && /^[0-9a-f-]{36}$/i.test(sp.creador) ? sp.creador : null;
  const page = Math.max(1, Number(sp.p) || 1);
  // Sin filtros de estado ni en la app (RITMYA, 24/11/2026) ni en la web (auditoría de Joan, 05/12/2026): la pestaña
  // Vídeos enseña todos en una sola lista (videoList). Solo queda el filtro por creador.
  const filter = VIDEO_FILTER;
  let videosQ = supabase.from("campaign_videos").select("*", { count: "exact" }).eq("campaign_id", id).in("status", filter.statuses).order("created_at", { ascending: filter.key === "pendientes" || filter.key === "publicacion" }).order("id");
  if (filter.pub) videosQ = videosQ.in("publication_status", filter.pub);
  if (filter.review) videosQ = videosQ.not("verification", "is", null);
  if (creatorFilter) videosQ = videosQ.eq("creator_id", creatorFilter);
  const bundleP = getOrgForCampaign(s, id);
  const campaignP = supabase.from("campaigns").select("*").eq("id", id).neq("status", "draft").maybeSingle();
  const [bundle, { data: campaign }, lite, approvedFull, activeOrg, apps, txs, { data: budgetReq }, { data: changeReq }, flow, commissions, pct, { data: videos, count: videoTotal }, budget, freeOrg, prizes, siblings, pricingParams] = await Promise.all([
    bundleP,
    campaignP,
    // Para contadores (filtros, por creador y fuera de plazo): solo columnas ligeras de todos los vídeos (#257).
    fetchAll((from, to) => supabase.from("campaign_videos").select("id, creator_id, application_id, status, publication_status").eq("campaign_id", id).order("id").range(from, to)),
    // Resultados (#146): todos los vídeos aprobados, no solo la página del filtro.
    fetchAll((from, to) => supabase.from("campaign_videos").select("*").eq("campaign_id", id).eq("status", "approved").order("id").range(from, to)),
    // La organización activa (la del layout, memorizada por petición): si la campaña es de otra, se nombra en la cabecera.
    getMyOrg(s),
    fetchAll((from, to) => supabase.from("campaign_applications").select("*").eq("campaign_id", id).order("created_at").order("id").range(from, to)),
    fetchAll((from, to) => supabase.from("org_transactions").select("kind, amount_cents, budget_used_cents, video_id, earning_id, reversal_of").eq("campaign_id", id).in("kind", ["charge", "adjustment"]).order("id").range(from, to)),
    supabase.from("campaign_budget_requests").select("id, amount_cents, created_at, extend_days").eq("campaign_id", id).eq("status", "pending").maybeSingle(),
    supabase.from("campaign_change_requests").select("*").eq("campaign_id", id).order("created_at", { ascending: false }).limit(1).maybeSingle(),
    getCampaignFlow(),
    // Campañas del sistema anterior: para estimar la reserva del posible bonus de una propuesta (se fija al aceptarla).
    getCommissions().catch(() => null),
    // Importes como los ve el artista: el % de servicio de la campaña (fijado al crearla); sin fila, el de la organización.
    campaignServicePct(id, async () => Number((await bundleP)?.org.service_pct ?? 0) || 0),
    videosQ.range((page - 1) * PAGE, page * PAGE - 1),
    campaignBudget(id),
    bundleP.then((b) => (b ? orgFreeBalance(b.org.id) : 0)),
    // Bolsa de premios (campañas nuevas): reservado, ranking provisional y premios pagados. Si falla, se dice en su panel.
    campaignP.then(({ data }) => (data ? campaignPrizeInfo(data).catch(() => "error" as const) : null)),
    // Otras campañas de la organización a las que se puede pasar presupuesto (A10): aprobadas o en marcha, con presupuesto.
    bundleP.then((b) => (b ? supabase.from("campaigns").select("id, name, kind").eq("org_id", b.org.id).in("status", ["approved", "active", "paused"]).not("budget_cents", "is", null).neq("id", id).order("created_at", { ascending: false }).limit(20).then((r) => r.data ?? []) : [])),
    getPricingParams(),
  ]);
  if (!bundle || !campaign || campaign.org_id !== bundle.org.id) notFound();
  const c = campaign;
  // Servicios de Ritmya (reunión del 06/11/2026): con «Elegid los creadores por mí» las propuestas y con «Gestionad las
  // aprobaciones» los vídeos los decide Ritmya; aquí se ven sin botones (el servidor tampoco lo permitiría).
  const services = campaignServices(c);
  const ritmyaPicks = services.select;
  const ritmyaReviews = services.review;
  // Importes como los ve el artista (reunión del 06/11/2026): lo que paga, con el % de servicio de la campaña (pct, fijado
  // al crearla, 05/12/2026) dentro. Por dentro (bolsa, saldo, cargos, precios) todo va en neto; aquí solo se enseña (g) y
  // se pasa a los componentes de decisión ya en bruto (la acción convierte lo que escriba).
  const g = (cents: number | null | undefined) => toOrgGross(cents, pct);
  const gn = (cents: number) => toOrgGross(cents, pct);
  const money = (cents: number | null | undefined) => formatMoney(g(cents));
  // Precios por vídeo (propuestas, contraofertas, precio acordado, coste de cada vídeo, CPM): el del creador ÷ (1 − %
  // de servicio), como todo. El presupuesto y el saldo, con g()/money() (el % es del total). docs/precios-y-comisiones.md
  const gp = (cents: number | null | undefined) => toOrgPrice(cents, pct);
  const price$ = (cents: number | null | undefined) => formatMoney(gp(cents));
  const isOwner = memberCan(bundle.membership.role, "money");
  // Aprobar, pedir cambios o rechazar vídeos y decidir publicaciones: el responsable o quien tenga el permiso (S3-4).
  const canVideos = memberCan(bundle.membership, "videos");
  const legacyBonus = c.prize_pool_pct == null;
  const admin = createAdminClient();
  const all = apps;
  const vids = videos ?? [];
  const ids = [...new Set([...all.map((a) => a.creator_id), ...vids.map((v) => v.creator_id)])];
  // Cargos sin vídeo (bonus) y sus anulaciones: el movimiento del creador dice de qué vídeo y de qué tipo son (#329).
  const earningIds = [...new Set(txs.filter((t) => !t.video_id && t.earning_id).map((t) => t.earning_id as string))];
  // Quién decidió cada propuesta (especificación de RITMYA, fase 4): alguien del equipo o, si no es del equipo ni el
  // creador, Ritmya. Incluye a quien ya no está en el equipo (status «removed»): lo decidió la organización igual.
  const deciderIds = [...new Set(all.map((a) => a.decided_by).filter((x): x is string => !!x && !all.some((a) => a.creator_id === x)))];
  // Por lotes de 200 ids (#auditoría I8).
  const [creators, accounts, earningRows, memberRows, deciderProfiles] = await Promise.all([
    inChunks(ids, (x) => admin.from("creators").select("user_id, display_name, avatar_url, niches, audience_country, city, birth_date, suggested_override_cents").in("user_id", x)),
    // Solo las columnas que se enseñan (#257).
    inChunks(ids, (x) => admin.from("creator_accounts").select("id, creator_id, platform, handle, url, verified, median_views_30d, followers, profile_summary, link_status").in("creator_id", x)),
    inChunks(earningIds, (x) => admin.from("earnings").select("id, video_id, kind, creator_id").in("id", x)),
    inChunks(deciderIds, (x) => admin.from("organization_members").select("user_id").eq("org_id", bundle.org.id).in("user_id", x)),
    inChunks(deciderIds, (x) => admin.from("profiles").select("id, full_name").in("id", x)),
  ]);
  const cr = (uid: string) => creators.find((x) => x.user_id === uid);
  const teamDeciders = new Map(memberRows.filter((m): m is typeof m & { user_id: string } => !!m.user_id).map((m) => [m.user_id, deciderProfiles.find((p) => p.id === m.user_id)?.full_name ?? null] as const));
  /** «por ti», «por Ana» o «por Ritmya» (null si lo decidió el creador o no consta). */
  const byWho = (a: (typeof all)[number]) => {
    const n = deciderName(deciderOf(a.decided_by, { creatorId: a.creator_id, me: s.userId, members: teamDeciders }));
    return n ? `por ${n}` : null;
  };
  // Resumen anónimo del perfil (11/11/2026): las cuentas medidas antes de existir se rellenan ahora, una vez, desde raw.
  const summaries = new Map<string, ProfileSummary | null>(accounts.map((a) => [a.id, (a.profile_summary as ProfileSummary | null) ?? null]));
  const missing = accounts.filter((a) => a.platform === "tiktok" && a.profile_summary == null).map((a) => a.id);
  if (missing.length) {
    const raws = await inChunks(missing, (x) => admin.from("creator_accounts").select("id, handle, raw").in("id", x).not("raw", "is", null));
    for (const r of raws) {
      const sum = summarizeTikTokProfile(r.raw, r.handle);
      summaries.set(r.id, sum);
      if (sum) after(async () => { const { error } = await admin.from("creator_accounts").update({ profile_summary: JSON.parse(JSON.stringify(sum)) }).eq("id", r.id); if (error) reportError("resumen de perfil", error, { account: r.id }); });
    }
  }
  const summaryOf = (uid: string) => {
    const m = main(uid) as (CreatorAccount & { id?: string }) | null;
    return m?.id ? profileSummaryText(summaries.get(m.id)) : null;
  };
  // Rango del creador según su tramo de views (19/11/2026, src/lib/cpm-tiers.ts), en neto, con el formato de su
  // propuesta (o, sin formato, el de la campaña o baile: pricingFormat), sin pasar del máximo por vídeo de la campaña
  // (como campaign_format_band_cents). Es la barra de la contraoferta; por abajo es orientativo: se puede ofrecer desde
  // 1 € (22/11/2026, campaign_applications_counter_floor).
  // Las campañas anteriores sin ningún CPM no tienen bandas por formato: el creador ve su rango de siempre
  // (proposalRangeFor) y el artista ve ese mismo, en bruto (campaignBandFormats, la misma regla que la ficha del creador).
  const legacyRange = c.kind !== "macro" && campaignBandFormats(c).length === 0;
  const medianOf = (uid: string, platform: string) => cpmMedianFor(accounts.filter((acc) => acc.creator_id === uid), platform);
  const bandOf = (uid: string, platform: string, format: string | null) => {
    if (legacyRange) {
      const x = cr(uid);
      return proposalRangeFor(accounts.filter((acc) => acc.creator_id === uid), x?.audience_country, platform, c, null, pricingParams, x?.suggested_override_cents ?? null);
    }
    const b = c.kind === "macro" ? null : tierRangeCents(medianOf(uid, platform), pricingFormat(format, c));
    if (!b || c.suggested_max_cents == null) return b;
    const maxCents = Math.min(b.maxCents, c.suggested_max_cents);
    return { minCents: Math.min(b.minCents, maxCents), maxCents };
  };
  // En el precio que ve el artista (con su % de servicio dentro: toOrgRange).
  const grossRange = (uid: string, platform: string, format: string | null) => {
    const b = bandOf(uid, platform, format);
    return b ? toOrgRange(b, pct) : null;
  };
  // «Su rango en baile: de 6 a 43 €» (sin formato en las campañas anteriores sin CPM: «Su rango: de 6 a 19 €»).
  const range$ = (uid: string, platform: string, format: string | null) => {
    const r = grossRange(uid, platform, format);
    return r ? rangeText(r.minCents, r.maxCents) : null;
  };
  const rangeLabel = (format: string | null) => (legacyRange ? null : formatLabel(pricingFormat(format, c)).toLowerCase());
  const main = (uid: string) => primaryAccount(accounts.filter((acc) => acc.creator_id === uid) as unknown as CreatorAccount[]);
  const st = CAMPAIGN_STATUS[c.status];
  const pendingProps = all.filter((a) => a.status === "requested");
  const countered = all.filter((a) => a.status === "countered");
  const accepted = all.filter((a) => a.status === "accepted");
  // Bloque 6b: colaboración directa con pasos (guion → borrador → publicar), con su creador dentro.
  const collabApp = c.kind === "macro" && isCollabType(c.collab_type) ? (accepted.find((a) => isCollabStage(a.collab_stage)) ?? null) : null;
  const collabSteps: CollabReviewStep[] = collabApp
    ? ((await createAdminClient().from("collab_steps").select("id, kind, body, status, org_comment, created_at, file_path, piece").eq("application_id", collabApp.id).order("created_at", { ascending: false })).data ?? []).map((x) => ({
        id: x.id, kind: x.kind as CollabReviewStep["kind"], body: x.body, status: x.status as CollabReviewStep["status"], org_comment: x.org_comment, created_at: x.created_at, hasFile: !!x.file_path, piece: x.piece,
      }))
    : [];
  // A3a: las que caducaron por no responder a la contraoferta salen de la campaña y no se listan en Propuestas.
  const closedApps = all.filter((a) => ["rejected", "withdrawn", "removed"].includes(a.status) && !counterExpired(a));
  const pendingCount = lite.filter((v) => v.status === "submitted").length;
  // Publicaciones que la verificación automática no pudo confirmar: las revisa la organización (#326).
  const pubReview = approvedFull.filter((v) => v.publication_status === "submitted" && v.verification != null).length;
  // Máximo de cada creador: el de la campaña o el que Ritmya ha pactado con él (otro vídeo, 29/12/2026).
  const maxOf = (uid: string) => maxVideosFor(c.max_videos_per_creator, all.find((a) => a.creator_id === uid));
  const approvedOf = (uid: string) => lite.filter((v) => v.creator_id === uid && v.status === "approved").length;
  // Antes de publicarla, «Libre» descuenta ya la parte de premios que se reservará al publicar (#424).
  const upcomingPrizes = upcomingPrizeReserveCents(c.status, budget);
  // La barra manda: «Quedan» solo baja al aprobar (gastado = pagados + aprobados por pagar) y aparte va lo comprometido
  // (aceptados sin vídeo y vídeos en revisión). Auditoría de Joan, 05/12/2026.
  // Con los bonus reservados (como campaign_budget.free_cents y approve_video): si no, «libre para aceptar» decía más que la BD (auditoría post-Joan).
  const committedNet = budget.pending_cents + (budget.agreed_reserved_cents ?? 0) + (budget.bonus_reserved_cents ?? 0);
  const bar = campaignBar(c.budget_cents, (budget.prize_reserved_cents ?? 0) + upcomingPrizes, budget.spent_cents + (budget.unpaid_cents ?? 0) + committedNet, pct, committedNet);
  const free = budget.free_cents != null ? budget.free_cents - upcomingPrizes : null;
  // Terminada o cancelada, lo no usado ya volvió al saldo libre: la tarjeta enseña lo gastado, no «Quedan».
  const closed = c.status === "finished" || c.status === "cancelled";
  // Cada cargo redondeado por separado, como Saldo (pregunta 3 de Codex). Cargos antiguos con sobreprecio: como antes.
  const spentGross = txs.some((t) => t.kind === "charge" && t.budget_used_cents != null && -t.amount_cents !== t.budget_used_cents) ? toOrgGross(budget.spent_cents, pct) : campaignSpentShownCents(txs, pct);
  // Cerrada, sigue reservado lo que aún se puede pagar: vídeos aprobados por publicar (y sus bonus) y los premios hasta
  // el reparto. «Lo demás volvió a tu saldo» no lo era todo (pruebas del 01/12/2026).
  const stillReserved = closed ? toOrgGross(budget.pending_cents + (budget.unpaid_cents ?? 0) + (budget.bonus_reserved_cents ?? 0) + (budget.prize_reserved_cents ?? 0), pct) : 0;
  const closedNote = stillReserved > 0 ? `${formatMoney(stillReserved)} siguen reservados para vídeos aprobados por publicar y premios por repartir; lo demás volvió a tu saldo` : "lo que no se usó volvió a tu saldo";
  const spentPct = bar && bar.total > 0 ? Math.min(100, Math.round((spentGross / bar.total) * 100)) : 0;
  // Rendimiento de la campaña: views de los vídeos aprobados (la última medida) y cuántos están publicados.
  const totalViews = approvedFull.reduce((n, v) => n + (Number(v.views) || 0), 0);
  const publishedCount = approvedFull.filter((v) => v.publication_status === "verified").length;
  // Agotada con lo gastado más lo comprometido (vídeos aprobados que se pagan al publicarse y bonus reservados).
  const exhausted = c.budget_cents != null && budgetUsedCents(budget) >= c.budget_cents;
  const poolLeft = bonusPoolLeft(budget);
  // Con la fecha de fin pasada ya no entran creadores aunque la tarea diaria aún no la haya terminado (accept_application).
  const today = todayMadrid();
  const openNo = campaignOpenForCreators(c.status, c.end_date, today);
  // Campaña llena: misma regla que accept_application (aceptados >= max_creators). Tampoco se contraoferta.
  const fullNo = c.max_creators != null && accepted.length >= c.max_creators ? `Ya tienes ${accepted.length} creadores, el máximo de la campaña.` : null;
  // Organización de la campaña en pausa: el plazo del primer vídeo no corre (como al creador).
  const orgPaused = bundle.org.status !== "active";
  const deadlineFrozen = c.status === "paused" || (orgPaused && (c.status === "approved" || c.status === "active"));
  const extendNo = canExtendBudget(c.status, c.budget_cents);
  // Bajar o mover presupuesto (A10 de la auditoría de Joan): como mucho lo que no está gastado, comprometido ni
  // reservado para premios, sin bajar del mínimo de una campaña normal (min_budget_eur, en bruto). En euros enteros y en
  // bruto, como lo escribe el artista; la base de datos lo vuelve a comprobar.
  const usedNet = budget.spent_cents + (budget.unpaid_cents ?? 0) + budget.pending_cents + (budget.agreed_reserved_cents ?? 0) + (budget.bonus_reserved_cents ?? 0) + (budget.prize_reserved_cents ?? 0);
  const minBudgetGross = c.kind === "macro" ? 100 : Math.max(100, flow.min_budget_eur * 100);
  const reduceMaxCents = c.budget_cents != null ? Math.max(0, Math.floor(Math.min(gn(c.budget_cents - usedNet), gn(c.budget_cents) - minBudgetGross) / 100) * 100) : 0;
  const reduceTargets = siblings.map((x) => ({ id: x.id, name: x.name, macro: x.kind === "macro" }));
  // A10c: bajar o mover va dentro de la hoja de «Ampliar presupuesto» (no con una ampliación pendiente ni sin tope).
  const reduceOption = !budgetReq && c.budget_cents != null ? { budgetGrossCents: gn(c.budget_cents), maxCents: reduceMaxCents, targets: reduceTargets } : null;
  const editMode = campaignEditMode(c.status);
  // Cargos reales por vídeo (lo que se descontó del saldo), con las anulaciones restadas (#134). Los bonus se cargan
  // sin vídeo: se atribuyen al creador por su movimiento, y sus anulaciones (reversal_of) también restan (#329).
  const creatorOfVideo = new Map(lite.map((v) => [v.id, v.creator_id] as const));
  const earningById = new Map(earningRows.map((x) => [x.id, x] as const));
  const charged = new Map<string, number>();
  const bonusOf = new Map<string, number>();
  let otherCharges = 0;
  for (const t of txs) {
    // Ajustes a mano de Ritmya sin vídeo ni cargo de origen: no son de ningún creador (salen en Saldo y facturas).
    if (t.kind === "adjustment" && !t.video_id && !t.reversal_of && !t.earning_id) continue;
    const e = !t.video_id && t.earning_id ? earningById.get(t.earning_id) : null;
    const vid = t.video_id ?? e?.video_id ?? null;
    // Bonus por vídeo (con vídeo) y premios de la bolsa (sin vídeo): del creador de su movimiento.
    const uid = e?.kind === "bonus" ? (vid ? creatorOfVideo.get(vid) : e.creator_id) : undefined;
    if (t.video_id) charged.set(t.video_id, (charged.get(t.video_id) ?? 0) - t.amount_cents);
    else if (uid) bonusOf.set(uid, (bonusOf.get(uid) ?? 0) - t.amount_cents);
    else otherCharges -= t.amount_cents;
  }
  const legacyCharges = txs.some((t) => t.kind === "charge" && t.budget_used_cents != null && -t.amount_cents !== t.budget_used_cents);
  const tab: Tab = (["propuestas", "creadores", "videos", "dinero"] as Tab[]).includes(sp.t as Tab) ? (sp.t as Tab) : (pendingCount || pubReview) && !pendingProps.length ? "videos" : "propuestas";
  // App (especificación de RITMYA): en Solicitudes, Pendientes de publicar y Aprobaciones, una tarjeta por creador o vídeo.
  // En la web (sistema Papel), igual: tarjetas sobre el fondo, sin la tarjeta que antes envolvía las pestañas.
  const appList = "space-y-3";
  const appItem = "rounded-[18px] border border-border bg-surface p-4";
  const counts: Record<Tab, number> = { propuestas: pendingProps.length, creadores: accepted.length, videos: pendingCount + pubReview, dinero: 0 };
  // Cobrado por creador en una pasada (antes: creadores × cargos × vídeos en cada render).
  const chargedByCreator = new Map<string, number>();
  for (const [vid, n] of charged) {
    const uid = creatorOfVideo.get(vid);
    if (uid) chargedByCreator.set(uid, (chargedByCreator.get(uid) ?? 0) + n);
  }
  // Dinero por creador: el total es la suma de lo que enseñan las filas (L-D6), no la suma de netos convertida de una vez.
  const moneyUids = [...new Set([...accepted.map((a) => a.creator_id), ...lite.filter((v) => v.status === "approved").map((v) => v.creator_id), ...bonusOf.keys()])];
  const moneyTotalShown = moneyUids.reduce((n, uid) => n + gn((chargedByCreator.get(uid) ?? 0) + (bonusOf.get(uid) ?? 0)), 0) + (otherCharges !== 0 ? gn(otherCharges) : 0);
  const overdueOf = (a: (typeof all)[number]) => !orgPaused && isOverdue(a, lite.filter((v) => v.application_id === a.id), undefined, c.status);
  const overdue = accepted.filter(overdueOf);
  // «N creadores dentro grabando»: solo quien aún puede subir vídeos (no ha llegado al máximo) o tiene uno aprobado por
  // publicar. Quien ya lo entregó todo no está grabando (pruebas del 01/12/2026).
  const recording = accepted.filter((a) => {
    const mine = lite.filter((v) => v.application_id === a.id);
    const max = maxOf(a.creator_id);
    const room = max == null || mine.filter((v) => countsForMax(v.status)).length < max;
    return room || mine.some((v) => v.status === "approved" && ["pending", "failed"].includes(v.publication_status ?? ""));
  });
  const suggested = c.suggested_min_cents != null && c.suggested_max_cents != null ? Math.round((c.suggested_min_cents + c.suggested_max_cents) / 200) * 100 : c.suggested_min_cents ?? c.suggested_max_cents ?? null;
  const base = `/app/artista/campanas/${c.id}`;
  const videosHref = (q: Record<string, string | null | undefined>) => {
    const u = new URLSearchParams({ t: "videos" });
    const next = { estado: filter.key, creador: creatorFilter, ...q };
    for (const [k, v] of Object.entries(next)) if (v) u.set(k, v);
    return `${base}?${u.toString()}`;
  };
  const pages = Math.max(1, Math.ceil((videoTotal ?? 0) / PAGE));
  // Una sola lista (A5, auditoría de Joan): el estado va en la etiqueta de cada vídeo, sin apartados con título. El orden
  // sigue poniendo arriba lo que hay que hacer: por revisar (borradores y publicaciones), cambios pedidos (aún se pueden
  // aprobar o rechazar), aprobados y el resto.
  const toReview = (v: (typeof vids)[number]) => v.status === "submitted" || (v.status === "approved" && v.publication_status === "submitted" && v.verification != null);
  const closedVids = vids.filter((v) => v.status !== "approved" && v.status !== "changes_requested" && !toReview(v));
  const videoList = [
    ...vids.filter(toReview),
    ...vids.filter((v) => v.status === "changes_requested"),
    ...vids.filter((v) => v.status === "approved" && !toReview(v)),
    ...closedVids,
  ];
  const decide = <Decide campaignId={c.id} status={c.status} pausedBy={c.paused_by} note={c.org_note ?? ""} isOwner={isOwner} hasBudget={c.budget_cents != null} hasServices={c.service_fee_cents > 0} pendingVideos={pendingCount} impact={{ proposals: pendingProps.length + countered.length, creators: accepted.length }} />;
  // App (fase 4, «Nueva campaña para aprobar»): si Ritmya la ha preparado y espera al artista, la decisión va arriba, bajo
  // la cabecera, y no al final de la página.
  const approveOnTop = inApp && c.status === "pending_approval";

  const Avatar = ({ uid, size = 36 }: { uid: string; size?: number }) => {
    const x = cr(uid);
    return x?.avatar_url ? (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={x.avatar_url} alt="" loading="lazy" decoding="async" style={{ width: size, height: size }} className="shrink-0 rounded-full object-cover" />
    ) : (
      <span aria-hidden="true" style={{ width: size, height: size }} className="flex shrink-0 items-center justify-center rounded-full bg-brand/20 text-xs font-bold text-brand">{(x?.display_name ?? "C")[0]}</span>
    );
  };
  /*
    Propuestas (12/11/2026): el artista ve quién propone —nombre, foto y @ con enlace a su perfil— además de sus cifras
    (mediana de views, seguidores, país de su audiencia, nichos). Antes (07/11) iba anónimo hasta aceptar.
  */
  const statsLine = (uid: string) => {
    const m = main(uid) as (CreatorAccount & { followers?: number | null }) | null;
    const x = cr(uid);
    const country = x?.audience_country ? (AUDIENCE_COUNTRIES.find(([k]) => k === x.audience_country)?.[1] ?? x.audience_country) : null;
    // Ciudad y edad del creador (13/11/2026); el género no se enseña al artista.
    const age = ageFromBirthDate(x?.birth_date);
    return (
      <p className="truncate text-xs text-muted">
        {m ? (
          <>
            {m.url ? <a href={m.url} target="_blank" rel="noreferrer" className="font-medium text-brand hover:underline">@{m.handle}</a> : <span className="font-medium text-foreground/80">@{m.handle}</span>}
            {` · ${formatNumber(m.median_views_30d)} views de mediana${m.followers != null ? ` · ${formatNumber(m.followers)} seguidores` : ""}`}
          </>
        ) : "sin cuenta"}
        {x?.city ? ` · ${x.city}` : ""}
        {age != null ? ` · ${age} años` : ""}
        {country ? ` · audiencia en ${country}` : ""}
        {x?.niches?.length ? ` · ${x.niches.map(nicheLabel).join(", ")}` : ""}
      </p>
    );
  };
  /** Descripción breve del perfil (para las propuestas). */
  const summaryLine = (uid: string) => {
    const t = summaryOf(uid);
    return t ? <p className="mt-0.5 text-xs text-foreground/80">{t}</p> : null;
  };
  const creatorLine = (uid: string) => {
    const m = main(uid);
    const x = cr(uid);
    return (
      <p className="truncate text-xs text-muted">
        {m ? `@${m.handle} · ${formatNumber(m.median_views_30d)} views de mediana` : "sin cuenta"}
        {x?.niches?.length ? ` · ${x.niches.map(nicheLabel).join(", ")}` : ""}
        {m?.url ? <> · <a href={m.url} target="_blank" rel="noreferrer" className="text-brand hover:underline">ver perfil</a></> : null}
      </p>
    );
  };

  // Avisos del estado de la campaña (los mismos en la web y en la app): en la app, en una tarjeta bajo la cabecera; en la
  // web, arriba de la columna derecha.
  const notices = (
    <>
      {collabApp && isCollabType(c.collab_type) && isCollabStage(collabApp.collab_stage) && ["approved", "active", "paused"].includes(c.status) && (
        <CollabReview campaignId={c.id} applicationId={collabApp.id} creatorName={cr(collabApp.creator_id)?.display_name || "el creador"} type={c.collab_type} stage={collabApp.collab_stage} clock={stageClock(collabApp, new Date(), c.status === "paused")} steps={collabSteps} canDecide={canVideos && !s.viewingAs} canCancel={isOwner && !s.viewingAs} piece={collabApp.collab_piece} total={c.max_videos_per_creator ?? 1} />
      )}
      {!extendNo && !isOwner && budgetReq && <p className="text-xs text-warn">Ampliación de {money(budgetReq.amount_cents)} pendiente de ingreso.</p>}
      {c.status === "pending_review" ? (
        c.review_note ? (
          <Notice tone="warn" title="Ritmya te pide cambios antes de publicarla">{c.review_note} <Link href={`${base}/editar`} className="text-brand underline">Editar la campaña</Link></Notice>
        ) : (
          <Notice tone="info" title="En revisión por Ritmya">La revisamos antes de publicarla y te avisamos. Los creadores aún no la ven; puedes seguir editándola.</Notice>
        )
      ) : c.status === "pending_approval" ? (
        approveOnTop ? null : <Notice tone="warn" title="Esta campaña espera tu aprobación">Revisa el brief, el presupuesto y las fechas y apruébala en el bloque <a href="#decision" className="text-brand underline">«Tu decisión»</a>. Hasta entonces los creadores no la ven.</Notice>
      ) : c.status === "paused" ? (
        <Notice tone="warn" title={c.paused_by === "org" ? "Campaña pausada por tu equipo" : "Campaña pausada por Ritmya"}>No entran creadores, no se suben vídeos ni se aprueban hasta reanudarla.</Notice>
      ) : exhausted && c.status !== "cancelled" && c.status !== "finished" ? (
        <Notice tone="danger" title="Presupuesto agotado">No se pueden aprobar más vídeos. {isOwner ? <a href="#ampliar-bolsa" className="text-brand underline">Amplía el presupuesto</a> : "Pide al responsable de tu organización que amplíe el presupuesto"} o rechaza los vídeos pendientes.</Notice>
      ) : (!ritmyaPicks && pendingProps.length) || (!ritmyaReviews && (pendingCount || pubReview)) || overdue.length ? (
        <Notice tone="info" title={`Te toca: ${[!ritmyaPicks && pendingProps.length ? `${pendingProps.length} propuesta${pendingProps.length > 1 ? "s" : ""} de precio` : "", !ritmyaReviews && pendingCount ? `${pendingCount} vídeo${pendingCount > 1 ? "s" : ""} por revisar` : "", !ritmyaReviews && pubReview ? `${pubReview} publicaci${pubReview > 1 ? "ones" : "ón"} por revisar` : "", overdue.length ? `${overdue.length} creador${overdue.length > 1 ? "es" : ""} fuera de plazo` : ""].filter(Boolean).join(", ")}`}>{inApp ? "Usa las pestañas de abajo." : "Usa las pestañas."}</Notice>
      ) : c.status === "finished" || c.status === "cancelled" ? null : (
        <p className="text-xs text-muted">Nada pendiente ahora mismo. {recording.length ? `${recording.length} creador${recording.length > 1 ? "es" : ""} dentro grabando.` : accepted.length ? `${accepted.length} creador${accepted.length > 1 ? "es" : ""} dentro, con todo entregado.` :"Cuando los creadores propongan su precio, aparecerán en Propuestas."}{countered.length ? ` ${countered.length} contraoferta${countered.length > 1 ? "s" : ""} esperando respuesta del creador.` : ""}</p>
      )}
      {(ritmyaPicks || services.trend || ritmyaReviews || c.service_fee_cents > 0) && (
        <p className="text-xs text-muted">
          Servicios de Ritmya: {SERVICE_KEYS.filter((k) => services[k]).map((k) => SERVICE_INFO[k].label).join(", ") || "ninguno"}
          {/* La cuota es el precio que viste al contratarla: tal cual, sin pasar a bruto. */}
          {c.service_fee_cents > 0 ? ` · ${formatMoney(c.service_fee_cents)} ${c.status === "pending_approval" ? "que se cobran a tu saldo al aprobarla" : ["draft", "pending_review"].includes(c.status) ? "que se cobran a tu saldo cuando Ritmya la publique" : "cobrados a tu saldo al publicarla"}` : ""}.
        </p>
      )}
      {changeReq?.status === "pending" && <Notice tone="info" title="Cambios pendientes de aprobar por Ritmya">Has pedido cambiar: {Object.keys(changeReq.changes as object).map((k) => FIELD_LABEL[k as ChangeField] ?? k).join(", ")}. Mientras, los creadores ven la versión actual.</Notice>}
      {changeReq && changeReq.status === "rejected" && changeReq.decided_at && withinDays(changeReq.decided_at, 14) && <Notice tone="warn" title="Ritmya no ha aplicado tus últimos cambios">{changeReq.admin_note ?? "Escríbenos si necesitas más detalles."}</Notice>}
    </>
  );
  // Botones de la web (Editar o Proponer cambios, Informe, CSV, Ampliar bolsa), a la derecha de la cabecera.
  const ghostSm = "vz-app-btn-ghost !min-h-11 !px-4 !text-sm";

  return (
    <>
      {!inApp && <div className="vz-head"><Link href="/app/artista/campanas" className="inline-flex min-h-11 items-center gap-1.5 text-[15px] font-bold"><Icon name="chevron" size={18} className="rotate-90" /> Mis campañas</Link></div>}

      {/* El layout avisa de la pausa de la organización activa; si la campaña es de otra pausada, el aviso va aquí. */}
      {orgPaused && activeOrg?.org.id !== bundle.org.id && (
        <div className="mb-4">
          <Notice tone="warn" title={`${bundle.org.name} está en pausa`}>
            Mientras esté en pausa no se pueden crear ni decidir campañas, vídeos ni publicaciones. Si es por falta de saldo, revisa <Link href={`/app/artista/dinero?org=${bundle.org.id}`} className="underline">Saldo y facturas</Link>; si no, escríbenos.
          </Notice>
        </div>
      )}

      {sp.creada === "1" && c.status === "pending_review" && <div className="mb-4"><Notice tone="ok" title="Campaña enviada a Ritmya">La revisamos y te avisamos por email. Mientras está en revisión puedes seguir editándola; los creadores no la ven hasta que la publiquemos.</Notice></div>}
      {/* A13: el enlace corto del sound no se pudo abrir al crearla. */}
      {sp.sound === "corto" && c.sound_url && isShortTikTok(c.sound_url) && <div className="mb-4"><Notice tone="warn" title="Revisa el enlace del sound">{SOUND_NOT_RESOLVED}</Notice></div>}

      {/* Cabecera. En la app (especificación de RITMYA, Campaña): portada, título, artista · formato · fin; tarjeta azul con
          las views, lo que queda de la bolsa y «Ver estadísticas»; Modificar y Ampliar. */}
      {inApp && (
        <div className="mb-4 space-y-4">
          <div className="flex items-center gap-3">
            <CampaignCover image={c.cover_url} video={c.cover_video_url} className="h-16 w-16 shrink-0" rounded="rounded-2xl" sizes="64px" />
            <div className="min-w-0">
              <h1 className="text-2xl font-extrabold leading-tight tracking-tight break-words">{c.name}</h1>
              <p className="flex flex-wrap items-center gap-x-1.5 text-sm text-muted">
                {[c.artist_name, campaignFormats(c).length ? campaignFormats(c).map((f) => FORMAT_INFO[f].label).join(" o ") : null, c.status === "finished" && c.finished_at ? `terminó el ${formatDateEs(c.finished_at)}` : c.end_date ? `hasta el ${formatDateEs(c.end_date)}` : null].filter(Boolean).join(" · ")}
                {campaignFormats(c).map((f) => <FormatIcon key={f} format={f} size={14} />)}
              </p>
              <span className={`mt-1 inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${st.tone}`}>{st.label}</span>
            </div>
          </div>
          <section className="vz-app-dark px-5 py-5" aria-label="Resumen de la campaña">
            <p className="text-sm opacity-80">Views gracias a tu campaña</p>
            <p className="text-[40px] font-extrabold leading-tight tabular-nums">{formatNumber(totalViews)}</p>
            <p className="text-xs opacity-75">{publishedCount} vídeo{publishedCount === 1 ? "" : "s"} publicado{publishedCount === 1 ? "" : "s"} · {accepted.length} creador{accepted.length === 1 ? "" : "es"} dentro</p>
            {bar && (
              <div className="mt-4">
                <div className="flex items-end justify-between gap-3">
                  <div>
                    <p className="whitespace-nowrap text-xl font-extrabold tabular-nums">{closed ? `Gastado ${formatMoney(spentGross)}` : `Quedan ${formatMoney(bar.left)}`}</p>
                    <p className="text-xs opacity-75">de {formatMoney(bar.total)}{closed ? ` · ${closedNote}` : ""}</p>
                  </div>
                  <p className="shrink-0 whitespace-nowrap text-xs opacity-75">{closed ? `${spentPct} % usado` : `Completada al ${bar.pct} %`}</p>
                </div>
                <div className="mt-2 flex h-2 overflow-hidden rounded-full bg-navy-2" aria-hidden="true">
                  <span className="block h-full bg-brand" style={{ width: `${Math.max(2, closed ? spentPct : bar.total > 0 ? ((bar.prizes + bar.spent) / bar.total) * 100 : 0)}%` }} />
                  {!closed && bar.committed > 0 && <span className="block h-full bg-brand/40" style={{ width: `${(bar.committed / bar.total) * 100}%` }} />}
                </div>
                {!closed && bar.committed > 0 && <p className="mt-1.5 text-xs opacity-75">Comprometido {formatMoney(bar.committed)} · libre para aceptar {formatMoney(bar.free)}</p>}
              </div>
            )}
            <Link href={`${base}/informe`} className="vz-app-btn mt-4 w-full">Ver estadísticas</Link>
          </section>
          {c.status !== "pending_review" && <Suspense fallback={null}><AppAudioViews c={c} /></Suspense>}
          <div className="grid grid-cols-2 gap-3">
            {editMode && !s.viewingAs ? <Link href={`${base}/editar`} className="vz-app-btn-ghost w-full">Modificar</Link> : <span />}
            {!extendNo && isOwner ? <AppExtendBudget campaignId={c.id} freeOrgCents={gn(freeOrg)} creditCents={gn(bundle.org.credit_limit_cents ?? 0)} pendingRequest={budgetReq ? { ...budgetReq, amount_cents: gn(budgetReq.amount_cents) } : null} initialOpen={sp.ampliar === "1"} endDate={c.end_date} maxEndDate={c.kind === "macro" ? null : maxCampaignEnd(c.start_date)} reduce={reduceOption} /> : <span />}
          </div>
          {approveOnTop && (
            <section id="decision" className="vz-app-card p-4" aria-labelledby="decision-title">
              <h2 id="decision-title" className="vz-app-h2">Nueva campaña para aprobar</h2>
              <p className="mt-1 mb-3 text-sm text-muted">Ritmya la ha preparado para ti. Revisa el brief, el presupuesto y las fechas más abajo; los creadores no la ven hasta que la apruebes.</p>
              {decide}
            </section>
          )}
        </div>
      )}

      {/* Cabecera de la web (diseño «web artista», págs. 8–11): portada pequeña, nombre, artista – canción, estado y fechas;
          a la derecha, las acciones. Debajo, las cifras: views, creadores dentro y lo que queda de la bolsa. */}
      {!inApp && (
        <div className="mb-6 space-y-4">
          <header className="flex flex-col gap-4 md:flex-row md:items-start">
            <div className="flex min-w-0 flex-1 items-start gap-4">
              <CampaignCover image={c.cover_url} video={c.cover_video_url} className="h-20 w-20 shrink-0 md:h-24 md:w-24" rounded="rounded-2xl" sizes="96px" />
              <div className="min-w-0 flex-1">
                {activeOrg?.org.id !== bundle.org.id && <p className="mb-0.5 text-xs font-semibold text-muted">Campaña de {bundle.org.name}</p>}
                <h1 className="text-2xl font-extrabold leading-tight tracking-tight break-words md:text-[28px]">{c.name}</h1>
                {(c.artist_name || c.song_title) && <p className="mt-0.5 text-sm text-muted">{[c.artist_name, c.song_title].filter(Boolean).join(" – ")}</p>}
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${st.tone}`}>{st.label}</span>
                  <CampaignFormatBadges c={c} />
                  <CampaignServiceBadges c={c} />
                </div>
                <p className="mt-1.5 text-xs text-muted">{[c.start_date ? `del ${formatDateEs(c.start_date)}${c.end_date ? ` al ${formatDateEs(c.end_date)}` : ""}` : c.end_date ? `hasta el ${formatDateEs(c.end_date)}` : "", `plazo para entregar el vídeo ${deliveryLabel(c.delivery_days)}`].filter(Boolean).join(" · ")}</p>
              </div>
            </div>
            <div className="flex flex-wrap items-start gap-2 md:max-w-[28rem] md:justify-end">
              {editMode && !s.viewingAs && <Link href={`${base}/editar`} className={ghostSm}><Icon name="upload" size={14} /> {editMode === "direct" ? "Editar" : "Proponer cambios"}</Link>}
              {/* Informe imprimible (reunión del 06/11/2026): resaltado cuando la campaña ha terminado. */}
              <Link href={`${base}/informe`} className={c.status === "finished" ? "vz-app-btn vz-app-btn-sm !text-sm" : ghostSm}><Icon name="stats" size={14} /> Informe de la campaña</Link>
              {downloads.csv && <a href={`${base}/export`} className={ghostSm} download><Icon name="invoice" size={14} /> CSV</a>}
              {!extendNo && isOwner && <ExtendBudget campaignId={c.id} freeOrgCents={gn(freeOrg)} creditCents={gn(bundle.org.credit_limit_cents ?? 0)} pendingRequest={budgetReq ? { ...budgetReq, amount_cents: gn(budgetReq.amount_cents) } : null} reduce={reduceOption} />}
            </div>
          </header>
          {/* Reunión del 09/11/2026: primero el rendimiento (views, creadores); el dinero, después, en azul noche. */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <div className="vz-app-card px-5 py-4">
              <p className="flex items-center gap-1.5 text-[13px] font-medium text-muted"><Icon name="stats" size={13} /> Views</p>
              <p className="mt-1 text-[28px] font-extrabold leading-tight tabular-nums">{formatNumber(totalViews)}</p>
              <p className="text-xs text-muted">{publishedCount} vídeo{publishedCount === 1 ? "" : "s"} publicado{publishedCount === 1 ? "" : "s"}</p>
            </div>
            <div className="vz-app-card px-5 py-4">
              <p className="flex items-center gap-1.5 text-[13px] font-medium text-muted"><Icon name="referrals" size={13} /> Creadores dentro</p>
              <p className="mt-1 text-[28px] font-extrabold leading-tight tabular-nums">{accepted.length}</p>
              <p className="text-xs text-muted">{c.max_creators ? `Máximo ${c.max_creators}` : pendingProps.length ? `${pendingProps.length} propuesta${pendingProps.length > 1 ? "s" : ""} por decidir` : "Sin máximo"}</p>
            </div>
            {/* Presupuesto como barra que se llena a medida que avanza la campaña (10/11/2026). */}
            <section className="vz-app-dark px-5 py-4 sm:col-span-2 lg:col-span-1" aria-label="Presupuesto de la campaña">
              {bar && closed ? (
                <>
                  <p className="text-[13px] opacity-80">Presupuesto</p>
                  <p className="mt-1 whitespace-nowrap text-[28px] font-extrabold leading-tight tabular-nums">Gastado {formatMoney(spentGross)}</p>
                  <p className="text-xs opacity-75">de {formatMoney(bar.total)} · {spentPct} % usado</p>
                  <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-navy-2" role="img" aria-label={`Gastado ${formatMoney(spentGross)} de ${formatMoney(bar.total)}.`}>
                    <span className="block h-full rounded-full bg-brand" style={{ width: `${Math.max(2, spentPct)}%` }} />
                  </div>
                  <p className="mt-1.5 text-[11px] opacity-75">La campaña está cerrada: {closedNote}.</p>
                </>
              ) : bar ? (
                <>
                  <p className="text-[13px] opacity-80">Presupuesto</p>
                  <p className="mt-1 whitespace-nowrap text-[28px] font-extrabold leading-tight tabular-nums">Quedan {formatMoney(bar.left)}</p>
                  <p className="text-xs opacity-75">de {formatMoney(bar.total)} · Completada al {bar.pct} %</p>
                  <div className="mt-2.5 flex h-1.5 overflow-hidden rounded-full bg-navy-2" role="img" aria-label={`Quedan ${formatMoney(bar.left)} de ${formatMoney(bar.total)}${bar.committed > 0 ? `, ${formatMoney(bar.committed)} comprometidos` : ""}${bar.prizes > 0 ? `; la bolsa de premios ocupa ${formatMoney(bar.prizes)}` : ""}.`}>
                    <span className="block h-full bg-brand" style={{ width: `${Math.max(2, bar.total > 0 ? ((bar.prizes + bar.spent) / bar.total) * 100 : 0)}%` }} />
                    {bar.committed > 0 && <span className="block h-full bg-brand/40" style={{ width: `${(bar.committed / bar.total) * 100}%` }} />}
                  </div>
                  {bar.committed > 0 && <p className="mt-1.5 text-[11px] opacity-75">Comprometido {formatMoney(bar.committed)} (aceptados y vídeos en revisión) · libre para aceptar {formatMoney(bar.free)}.</p>}
                  {bar.prizes > 0 && <p className="mt-1.5 text-[11px] opacity-75">Incluye {formatMoney(bar.prizes)} de la bolsa de premios{bar.prizesNet !== bar.prizes ? ` (${formatMoney(bar.prizesNet)} en premios para los creadores)` : ""}.</p>}
                </>
              ) : (
                <>
                  <p className="text-[13px] opacity-80">Presupuesto</p>
                  <p className="mt-1 text-[28px] font-extrabold leading-tight">Sin tope</p>
                </>
              )}
            </section>
          </div>
        </div>
      )}

      {/* Gestión. En la web, dos columnas: las pestañas y, a la derecha (~320 px), avisos, bolsa de premios, tu decisión,
          resultados y brief. En la app (y en la web estrecha), una sola columna con el orden de siempre: avisos, pestañas,
          bolsa de premios, resultados, brief y decisión (order-*). */}
      <div className="flex flex-col gap-6 md:grid md:grid-cols-[minmax(0,1fr)_minmax(0,320px)] md:items-start md:gap-6">
        <div className="contents md:block md:min-w-0">
        <section className={inApp ? "order-2 rounded-[var(--radius-card)] border border-border bg-surface shadow-[0_1px_2px_rgba(16,17,20,0.04)]" : "order-2 min-w-0 md:order-none"}>
          <ClientTabs initial={inApp && tab === "dinero" ? "propuestas" : tab}>
          {inApp ? (
            // App: los mismos nombres que en la web (A5, auditoría de Joan): Propuestas · Creadores dentro · Vídeos; el ranking,
            // con un botón aparte.
            <>
            <nav aria-label="Apartados de la campaña" className="vz-seg mx-3 mt-3">
              {TABS.filter((tb) => tb.key !== "dinero").map((tb) => (
                <TabLink key={tb.key} k={tb.key} href={`${base}?t=${tb.key}`} className="vz-seg-tab aria-[current=page]:bg-surface aria-[current=page]:text-foreground aria-[current=page]:shadow-sm" activeClassName="" idleClassName="">
                  <span className="text-[12px] leading-tight">{tb.label}</span>
                  {counts[tb.key] > 0 && tb.key !== "creadores" && <span className="vz-seg-dot" aria-hidden="true" />}
                </TabLink>
              ))}
            </nav>
            {prizes && (
              <div className="mx-3 mt-2 flex justify-end">
                <a href="#premios" className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-navy px-3 text-xs font-bold text-cream"><Icon name="trophy" size={14} /> Ranking de la bolsa de premios</a>
              </div>
            )}
            </>
          ) : (
          // Web: pestañas subrayadas (la activa, con la raya naranja), con el contador de pendientes.
          <nav aria-label="Secciones de la campaña" className="flex gap-6 overflow-x-auto border-b border-border">
            {TABS.map((tb) => (
              <TabLink key={tb.key} k={tb.key} href={`${base}?t=${tb.key}`} className="-mb-px flex min-h-11 shrink-0 items-center gap-1.5 border-b-[3px] py-2.5 text-[15px] font-semibold transition" activeClassName="border-brand text-foreground" idleClassName="border-transparent text-muted hover:text-foreground">
                {tb.label}
                {(counts[tb.key] > 0 || (tb.key === "creadores" && c.max_creators != null)) && <span className={`rounded-full px-1.5 text-[11px] ${tb.key === "creadores" ? "bg-foreground/[0.07] text-foreground/80" : "bg-brand text-on-brand"}`}>{counts[tb.key]}{tb.key === "creadores" && c.max_creators != null ? `/${c.max_creators}` : ""}<span className="sr-only"> {tb.countLabel}{tb.key === "creadores" && c.max_creators != null ? " de un máximo de " + c.max_creators : ""}</span></span>}
              </TabLink>
            ))}
          </nav>
          )}
          <div className={inApp ? "p-5" : "pt-5"}>
            <TabPanel k="propuestas">
              <>
                <p className="mb-4 text-xs text-muted">{`Cada creador propone su precio por vídeo dentro de su rango (según sus views y el formato).${ritmyaPicks ? "" : " Acepta, haz contraoferta o rechaza."}`} El precio que acordéis vale para todos sus vídeos en esta campaña y es lo que descuenta del presupuesto cada vídeo aprobado.</p>
                {ritmyaPicks && <div className="mb-4"><Notice tone="info" title="Ritmya elige los creadores de esta campaña">Contrataste «Elegid los creadores por mí»: aquí ves las propuestas y lo que costaría cada creador, pero las acepta, contraoferta o rechaza Ritmya. Te avisamos con cada decisión.</Notice></div>}
                {(openNo ?? fullNo) && (pendingProps.length > 0 || countered.length > 0) && <p className="mb-3 rounded-lg bg-foreground/[0.03] px-3 py-2 text-xs text-foreground/80">{openNo ?? fullNo}</p>}
                {pendingProps.length === 0 && countered.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-border px-5 py-8 text-center text-sm text-muted">
                    {c.status === "pending_approval" ? "Aprueba la campaña para que los creadores empiecen a proponer." : c.status === "pending_review" ? "Cuando Ritmya la publique, los creadores empezarán a proponer." : c.status === "finished" || c.status === "cancelled" ? "No hay propuestas pendientes." : "No hay propuestas pendientes. Los creadores aprobados ven la campaña y te llegará un aviso con cada propuesta."}
                  </div>
                ) : (
                  <>
                  <p className="mb-1 text-xs text-muted">De cada creador ves su nombre, su @, sus cifras y el precio que propone.</p>
                  <ul className={appList}>
                    {[...pendingProps, ...countered].map((a) => {
                      const isCounter = a.status === "countered";
                      const perVideo = (isCounter ? a.counter_cents : a.proposed_cents) ?? 0;
                      // Reserva de su posible bonus (como mucho bonus_pct_of_price % del precio; approve_video la limita a la bolsa de bonus).
                      // Solo en campañas del sistema anterior: las de la bolsa de premios no reservan bonus por vídeo.
                      const possibleBonus = commissions && legacyBonus ? bonusCents(perVideo, LEGACY_BONUS_PCT) : null;
                      const fit = videosThatFit(free, perVideo, possibleBonus, poolLeft);
                      return (
                        <li key={a.id} className={appItem}>
                          <div className="flex flex-wrap items-center gap-3">
                            <Avatar uid={a.creator_id} />
                            <div className="min-w-0 flex-1">
                              <p className="font-semibold">{cr(a.creator_id)?.display_name ?? "Creador"} {isCounter && <span className="ml-1 rounded-full bg-brand/15 px-2 py-0.5 text-[11px] font-semibold text-brand">Esperando su respuesta a la contraoferta</span>}</p>
                              {statsLine(a.creator_id)}
                              {summaryLine(a.creator_id)}
                            </div>
                            <div className="text-right">
                              {/* En contraoferta, la cifra principal es la tuya (#250). */}
                              <p className="text-[11px] text-muted">{isCounter ? `${deciderOf(a.decided_by, { creatorId: a.creator_id, me: s.userId, members: teamDeciders })?.kind === "me" ? "Tu contraoferta" : "Contraoferta"}${a.format ? ` · ${formatLabel(a.format)}` : ""}` : a.format ? `${formatLabel(a.format)} · propone` : "Pide"}</p>
                              <p className="text-2xl font-semibold">{price$(perVideo)}</p>
                              <p className="text-[11px] text-muted">por vídeo{isCounter ? ` · pidió ${price$(a.proposed_cents)}` : ""}</p>
                              {range$(a.creator_id, a.platform, a.format) && <p className="text-[11px] text-muted">Su rango{rangeLabel(a.format) ? ` en ${rangeLabel(a.format)}` : ""}: {range$(a.creator_id, a.platform, a.format)}</p>}
                            </div>
                          </div>
                          <p className="mt-2 rounded-lg bg-foreground/[0.04] px-3 py-2 text-xs text-foreground/80">
                            {isCounter ? "Si el creador acepta" : ritmyaPicks ? "Si Ritmya lo acepta" : "Si aceptas"}, el precio acordado será <strong className="text-foreground">{price$(perVideo)}</strong> por vídeo: es lo que descuenta del presupuesto cada vídeo suyo que {ritmyaReviews ? "se apruebe" : "apruebes"}{fit != null ? ` (${fitPhrase(fit, c.max_videos_per_creator, toOrgPrice(perVideo, pct))}, descontando lo pendiente de aprobar${possibleBonus ? " y la reserva de su posible bonus por vídeo" : ""})` : ""}.
                            {isCounter && a.decided_at ? ` · Contraoferta enviada${byWho(a) ? ` ${byWho(a)}` : ""} el ${formatDateTimeEs(a.decided_at)}.` : ""}
                          </p>
                          {/* Solo en la app de iOS, un «Reportar» discreto (App Store 1.2; C8 / A12 de la auditoría de Joan). */}
                          <div className="mt-2"><ReportButton target="creator" id={a.creator_id} /></div>
                          {!ritmyaPicks && <div className="mt-3"><ProposalDecision applicationId={a.id} status={a.status} range={grossRange(a.creator_id, a.platform, a.format)} rangeLabel={rangeLabel(a.format)} proposedCents={gp(a.proposed_cents)} freeCents={gp(free)} blocked={openNo ?? fullNo} acceptBlocked={acceptBudgetProblem(free, a.proposed_cents)} suggestedCents={gp(suggested)} bonusPct={legacyBonus && commissions ? LEGACY_BONUS_PCT : null} bonusPoolLeftCents={gp(poolLeft)} maxPerCreator={c.max_videos_per_creator} minCents={toOrgPrice(flow.block_below_range && a.band_min_cents != null ? Math.max(MIN_PRICE_CENTS, a.band_min_cents) : MIN_PRICE_CENTS, pct)} maxCents={a.band_max_cents != null ? toOrgPrice(a.band_max_cents, pct) : null} /></div>}
                        </li>
                      );
                    })}
                  </ul>
                  </>
                )}
                {closedApps.length > 0 && (
                  <details className="mt-4 text-xs text-muted">
                    <summary className="min-h-11 cursor-pointer py-3">Cerradas ({closedApps.length}): rechazadas, retiradas o dadas de baja</summary>
                    <ul className="mt-2 space-y-1">
                      {closedApps.map((a) => (
                        <li key={a.id}>{cr(a.creator_id)?.display_name ?? "Creador"} · <span className={applicationStatusOf(a, c.status).tone.split(" ")[1]}>{applicationStatusOf(a, c.status).label}</span>{a.status !== "withdrawn" && byWho(a) ? ` ${byWho(a)}` : ""}{a.counter_note ? ` · motivo: ${a.counter_note}` : ""}</li>
                      ))}
                    </ul>
                  </details>
                )}
              </>
            </TabPanel>

            <TabPanel k="creadores">
              {accepted.length ? (
                <ul className={appList}>
                  {accepted.map((a) => {
                    const mine = lite.filter((v) => v.application_id === a.id);
                    const late = overdueOf(a);
                    // Plazos automáticos (05/12/2026): si no le da más tiempo (una vez), sale solo.
                    const exit = late ? overdueExit(a, flow.extend_window_hours) : null;
                    return (
                      <li key={a.id} className={appItem}>
                        <div className="flex flex-wrap items-center gap-3">
                          <Avatar uid={a.creator_id} />
                          <div className="min-w-0 flex-1">
                            <p className="font-semibold">{cr(a.creator_id)?.display_name ?? "Creador"} {late && <span className="vz-app-tag vz-app-tag-review ml-1 !px-2 !py-0.5 !text-[11px]">Fuera de plazo</span>}</p>
                            {creatorLine(a.creator_id)}
                            {a.decided_at && <p className="text-xs text-muted">{a.decided_by === a.creator_id ? "Aceptó la contraoferta" : `Aceptado${byWho(a) ? ` ${byWho(a)}` : ""}`} el {formatDateTimeEs(a.decided_at)}</p>}
                          </div>
                          <div className="text-right text-xs">
                            <p className="font-semibold text-foreground">{a.format ? `${formatLabel(a.format)} · ` : ""}{price$(a.agreed_cents)} / vídeo</p>
                            {range$(a.creator_id, a.platform, a.format) && <p className="text-muted">Su rango: {range$(a.creator_id, a.platform, a.format)}</p>}
                            <p className="text-muted">{approvedOf(a.creator_id)}{maxOf(a.creator_id) ? `/${maxOf(a.creator_id)}` : ""} aprobados · {mine.filter((v) => v.status === "submitted").length} en revisión</p>
                          </div>
                        </div>
                        {a.deadline_at && (() => {
                          const delivered = !videoDue(a, mine);
                          // En pausa (campaña u organización) el plazo no corre y se alarga lo que dure: la fecha aún no es la final.
                          if (deadlineFrozen && !delivered) return <p className="mt-2 text-xs text-muted">Plazo para entregar el vídeo congelado: {c.status === "paused" ? "la campaña" : "la organización"} está en pausa y el plazo se alarga lo que dure la pausa.</p>;
                          if (delivered) return <p className="mt-2 text-xs text-muted">Plazo para entregar el vídeo: {formatDateTimeEs(a.deadline_at)} · ya ha subido vídeo</p>;
                          // Cuenta atrás (diseño, Pendientes de publicar): «Quedan N h» o «Venció hace N días» con la barra del
                          // plazo consumido; la fecha y hora, debajo. Solo se enseña: el plazo es el mismo deadline_at de siempre.
                          const cd = deliveryCountdown(a.deadline_at, a.decided_at, c.delivery_days);
                          return (
                            <div className="mt-3">
                              <p className={`flex items-center gap-1 text-xs font-semibold ${late ? "text-danger" : cd.past ? "text-muted" : "text-foreground"}`}>
                                <Icon name="clock" size={12} /> {late ? `Fuera de plazo · ${cd.text.charAt(0).toLowerCase()}${cd.text.slice(1)}` : cd.text}
                              </p>
                              <div className="vz-app-track mt-1.5" aria-hidden="true"><span className={late ? "!bg-danger" : "!bg-navy"} style={{ width: `${Math.max(3, Math.round(cd.used * 100))}%` }} /></div>
                              <p className={`mt-1 text-xs ${late ? "text-danger" : "text-muted"}`}>
                                {/* «Fuera de plazo» ya va en la etiqueta y en la cuenta atrás: aquí, solo la fecha. */}
                                Plazo para entregar el vídeo: {formatDateTimeEs(a.deadline_at)}
                              </p>
                              {exit?.exitAt && <p className="mt-1 text-xs text-danger">{exit.canExtend ? `Si no le das más tiempo, saldrá de la campaña el ${formatDateTimeEs(exit.exitAt)} y se liberará lo reservado.` : "Ya le diste tiempo extra: si no entrega, saldrá de la campaña al vencer."}</p>}
                            </div>
                          );
                        })()}
                        <div className="mt-2 flex flex-wrap items-center gap-2">
                          <Link href={videosHref({ estado: "todos", creador: a.creator_id, p: null })} className="btn-ghost min-h-11 text-xs">Ver sus vídeos</Link>
                          <CreatorTools applicationId={a.id} overdue={late} extendHours={exit?.canExtend ? flow.extend_hours : null} />
                        </div>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <div className="rounded-xl border border-dashed border-border px-5 py-8 text-center text-sm text-muted">{c.status === "finished" || c.status === "cancelled" ? "No hay creadores dentro." : "Todavía no hay creadores dentro. Acepta propuestas en la pestaña Propuestas."}</div>
              )}</TabPanel>

            <TabPanel k="videos">
              <>
                {ritmyaReviews && <div className="mb-4"><Notice tone="info" title="Ritmya gestiona las aprobaciones de esta campaña">Contrataste «Gestionad las aprobaciones»: aquí ves los vídeos y lo que cuesta cada uno, pero los aprueba, pide cambios o rechaza Ritmya, y también revisa las publicaciones.</Notice></div>}
                {/* Filtro por creador en la URL (#248) */}
                {creatorFilter && <div className="mb-4 flex flex-wrap items-center gap-1 text-xs" role="group" aria-label="Filtrar vídeos por creador">
                  {creatorFilter && (
                    <Link href={videosHref({ creador: null, p: null })} className="inline-flex min-h-11 items-center gap-1 rounded-full bg-brand/15 px-3 font-semibold text-brand">
                      {cr(creatorFilter)?.display_name ?? "Creador"} <Icon name="close" size={12} /><span className="sr-only">Quitar filtro de creador</span>
                    </Link>
                  )}
                </div>}
                {vids.length ? (
                  <ul className={appList}>
                    {videoList.map((v) => {
                      const vs = VIDEO_STATUS[v.status];
                      const app = all.find((a) => a.id === v.application_id);
                      // Mismo importe que cobrará la aprobación (propuesta aceptada) o el congelado al aprobar (#42).
                      const price = videoPrice(v, app);
                      const charge = charged.get(v.id);
                      const max = maxOf(v.creator_id);
                      const reachedMax = max != null && approvedOf(v.creator_id) >= max;
                      const blocked = canApproveVideo(v.status, c.status, app?.status ?? null) ?? (price == null ? "Sin propuesta aceptada: no se puede aprobar." : reachedMax ? `Ya tiene ${max} vídeos aprobados, el máximo por creador de esta campaña.` : undefined);
                      const reverseNo = canReverseApproval(v.status, v.decided_at);
                      // Con pay_on = 'publication' un borrador aprobado no está pagado hasta verificar la publicación (#304).
                      const unpaid = v.status === "approved" && !v.earning_id;
                      return (
                        <li key={v.id} className={appItem}>
                          <div className="flex flex-wrap items-center gap-3 sm:flex-nowrap">
                            <Avatar uid={v.creator_id} size={32} />
                            <div className="min-w-0 flex-1 basis-40">
                              <p className="font-semibold">{cr(v.creator_id)?.display_name ?? "Creador"} <span className={`ml-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${videoStage(v).tone || vs.tone}`}>{videoStage(v).label || vs.label}</span></p>
                              <p className="text-xs text-muted">{formatDateTimeEs(v.created_at)}{v.caption ? ` · «${v.caption}»` : ""}</p>
                              {/* Plazo de revisión (M8): review_hours de Parámetros (72 h por defecto) desde review_from, que se mueve
                                  con las pausas, como la aprobación automática. Con 0 horas no hay plazo. */}
                              {v.status === "submitted" && !ritmyaReviews && reviewHoursText(v.review_from ?? v.created_at, flow.review_hours) && <p className="mt-0.5 flex items-center gap-1 text-xs font-semibold text-brand-ink"><Icon name="clock" size={12} /> {reviewHoursText(v.review_from ?? v.created_at, flow.review_hours)}</p>}
                            </div>
                            <div className="flex w-full flex-wrap gap-2 text-xs sm:w-auto sm:shrink-0">
                              {reviewLink(v) && (() => { const url = reviewLink(v)!; const pl = platformOf(url); return <a href={url} target="_blank" rel="noreferrer" className="btn-secondary min-h-11 text-xs"><Icon name={pl.icon} size={12} /> {pl.label}</a>; })()}
                              {v.file_path && downloads.files && <a href={`/app/artista/archivo?video=${v.id}`} target={inApp ? undefined : "_blank"} rel="noreferrer" className="btn-secondary min-h-11 text-xs"><Icon name="external" size={12} /> Ver archivo</a>}
                            </div>
                          </div>
                          <p className="mt-2 text-xs text-foreground/80">
                            {v.status === "approved" ? (
                              unpaid ? (
                                <>Vídeo aceptado: <strong className="text-foreground">{price$(price)}</strong> comprometidos en el presupuesto. Se cargan a tu saldo al verificarse la publicación.</>
                              ) : (
                              <>Coste del vídeo: <strong className="text-foreground">{price$(price)}</strong>{charge != null ? <> · cargado a tu saldo: <strong className="text-foreground">{money(charge)}</strong></> : null}</>
                              )
                            ) : v.status === "cancelled" ? (
                              <>Anulado: el cargo se devolvió al presupuesto y a tu saldo.</>
                            ) : price != null && (v.status === "submitted" || v.status === "changes_requested") ? (
                              flow.pay_on === "publication" ? (
                                <>Si lo apruebas: <strong className="text-foreground">{price$(price)}</strong> quedan comprometidos en el presupuesto y se cargan al verificarse la publicación</>
                              ) : (
                                <>Si lo apruebas: cargo al presupuesto <strong className="text-foreground">{price$(price)}</strong></>
                              )
                            ) : v.status === "rejected" && (v.org_comment ?? "").startsWith("Aprobación anulada") ? (
                              // org_reverse_video de un borrador sin pagar: pasa a rechazado sin mover dinero.
                              <>Aprobación anulada: no se cobró nada.</>
                            ) : v.status === "rejected" ? (
                              <>No aprobado.</>
                            ) : (
                              <>Este vídeo no corresponde a un creador aceptado en la campaña: no se puede aprobar.</>
                            )}
                            {max ? ` · ${approvedOf(v.creator_id)}/${max} aprobados de este creador` : ""}
                            {v.org_comment ? ` · comentario: ${v.org_comment}` : ""}
                          </p>
                          <PublicationPanel v={v} by="org" servicePct={pct} showStatus={false} readOnly={!!s.viewingAs} canReview={canVideos && !ritmyaReviews} />
                          {!ritmyaReviews && (v.status === "submitted" || v.status === "changes_requested") && (
                            <div className="mt-3">
                              <VideoDecision videoId={v.id} status={v.status} payOn={flow.pay_on} priceCents={gp(price)} bonusCents={gp(app?.bonus_target_views != null ? app.bonus_cents : null)} bonusPoolLeftCents={gp(poolLeft)} freeCents={gp(free != null ? free + (v.status === "submitted" && price != null ? price : 0) : null)} leftAfterCents={v.status === "submitted" && bar ? Math.max(0, bar.left - (gp(price) ?? 0)) : null} blocked={blocked ?? undefined} changesBlocked={canRequestChanges(v.status, c, today) ?? undefined} canDecide={canVideos} app={inApp} />
                            </div>
                          )}
                          {/* Boost code (especificación de RITMYA): solo en vídeos aprobados. */}
                          {v.status === "approved" && (v.boost_requested_at || canVideos) && <div className="mt-2"><BoostCode videoId={v.id} requested={!!v.boost_requested_at} code={v.boost_code} canRequest={canVideos && !s.viewingAs} /></div>}
                          {v.status === "approved" && !reverseNo && isOwner && !ritmyaReviews && <div className="mt-2"><ReverseApproval videoId={v.id} amountCents={unpaid ? gp(price) : g(charge ?? price)} paid={!unpaid} /></div>}
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <div className="rounded-xl border border-dashed border-border px-5 py-8 text-center text-sm text-muted">{inApp && !creatorFilter ? "Todavía no hay vídeos. Llegan cuando los creadores aceptados los suben; te avisamos." : filter.key === "pendientes" && !creatorFilter ? "No hay vídeos por revisar. Llegan cuando los creadores aceptados los suben; te avisamos." : filter.key === "publicacion" && !creatorFilter ? "No hay publicaciones por revisar. Si la comprobación automática no puede confirmar un enlace, aparece aquí y te avisamos." : "No hay vídeos con este filtro."}</div>
                )}
                {pages > 1 && (
                  <nav aria-label="Páginas de vídeos" className="mt-4 flex items-center justify-between text-xs text-muted">
                    {page > 1 ? <Link href={videosHref({ p: String(page - 1) })} className="btn-ghost min-h-11 text-xs">← Anteriores</Link> : <span />}
                    <span>Página {page} de {pages}</span>
                    {page < pages ? <Link href={videosHref({ p: String(page + 1) })} className="btn-ghost min-h-11 text-xs">Siguientes →</Link> : <span />}
                  </nav>
                )}
              </>
            </TabPanel>

            <TabPanel k="dinero">
              <>
                <p className="mb-4 text-xs text-muted">Lo que se ha cargado a tu saldo por cada creador (cargos reales de vídeos, premios de la bolsa de premios y bonus de campañas anteriores, con las anulaciones descontadas). Solo cuentan los vídeos aprobados, que cobran su precio; los premios se reparten al cerrar la campaña. {downloads.csv ? <a href={`${base}/export`} className="text-brand underline" download>Descargar CSV</a> : "El CSV se descarga en ritmya.com desde el navegador."}</p>
                {accepted.length || charged.size || bonusOf.size ? (
                  <div className="vz-app-card overflow-x-auto px-4 py-2">
                    <table className="w-full min-w-[32rem] text-sm [&_td+td]:pl-3 [&_th+th]:pl-3">
                      <caption className="sr-only">Dinero por creador</caption>
                      <thead className="text-left text-xs font-medium text-muted">
                        <tr><th scope="col" className="py-2">Creador</th><th scope="col" className="text-right">€/vídeo</th><th scope="col" className="text-right">Aprobados</th><th scope="col" className="text-right">Cobrado</th><th scope="col" className="text-right">% del presupuesto</th></tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {moneyUids.map((uid) => {
                          const app = all.find((a) => a.creator_id === uid && a.status === "accepted") ?? all.find((a) => a.creator_id === uid);
                          const bonus = bonusOf.get(uid) ?? 0;
                          const total = (chargedByCreator.get(uid) ?? 0) + bonus;
                          return (
                            <tr key={uid}>
                              <td className="py-2 font-medium">{cr(uid)?.display_name ?? "Creador"}</td>
                              <td className="text-right">{price$(app?.agreed_cents ?? null)}</td>
                              <td className="text-right">{approvedOf(uid)}{maxOf(uid) ? `/${maxOf(uid)}` : ""}</td>
                              <td className="text-right font-semibold text-ok">{formatMoney(g((chargedByCreator.get(uid) ?? 0) + bonus) ?? 0)}{bonus ? <span className="block text-[11px] font-normal text-muted">incl. {formatMoney(g(bonus) ?? 0)} de premios o bonus</span> : null}</td>
                              <td className="text-right text-muted">{c.budget_cents ? `${Math.round((total / c.budget_cents) * 100)} %` : "—"}</td>
                            </tr>
                          );
                        })}
                        {otherCharges !== 0 && (
                          <tr>
                            <td className="py-2 font-medium text-foreground/80">Otros cargos</td><td /><td />
                            <td className="text-right font-semibold text-ok">{money(otherCharges)}</td>
                            <td className="text-right text-muted">{c.budget_cents ? `${Math.round((otherCharges / c.budget_cents) * 100)} %` : "—"}</td>
                          </tr>
                        )}
                      </tbody>
                      <tfoot className="border-t border-foreground/20 text-sm font-semibold">
                        <tr>
                          <td className="py-2">Total</td><td /><td className="text-right">{lite.filter((v) => v.status === "approved").length}</td>
                          {/* Lo cargado al saldo, como en Saldo y facturas (÷ 0,80), también los premios y bonus (orgTxShownCents). */}
                          <td className="text-right text-ok">{formatMoney(moneyTotalShown)}</td>
                          <td className="text-right text-muted">{c.budget_cents ? `${Math.round((budget.spent_cents / c.budget_cents) * 100)} % del presupuesto` : "—"}</td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                ) : (
                  <div className="rounded-xl border border-dashed border-border px-5 py-8 text-center text-sm text-muted">Todavía no se ha gastado nada. Cada vídeo que apruebes aparecerá aquí con su desglose.</div>
                )}
                {legacyCharges && (
                  <p className="mt-4 text-xs text-muted">Algunos vídeos aprobados antes del cambio de modelo se cargaron a tu saldo por un importe distinto del que descuenta el presupuesto.</p>
                )}
              </>
            </TabPanel>
          </div>
          </ClientTabs>
        </section>
        </div>

        <div className="contents md:block md:min-w-0 md:space-y-5">
          {/* Avisos del estado (en la app y en la web estrecha, encima de las pestañas). Se oculta si no hay ninguno. */}
          <div className="vz-app-card order-1 overflow-hidden md:order-none [&:has(>div:empty)]:hidden">
            <div className={inApp ? "flex flex-col gap-4 p-4" : "flex flex-col gap-3 p-4"}>{notices}</div>
          </div>
          {prizes && (
            // Bolsa de premios y su ranking provisional (diseño, pág. 11 y P.15): la pastilla «Ranking de la bolsa de
            // premios» de la app lleva aquí (#premios).
            <section className="vz-app-card order-3 overflow-hidden md:order-none" aria-labelledby="premios-title">
              <span id="premios" className="block scroll-mt-20" aria-hidden="true" />
              <div className="flex items-center gap-2 bg-navy px-5 py-3.5 text-cream">
                <Icon name="trophy" size={16} />
                <h2 id="premios-title" className="text-[15px] font-extrabold tracking-tight">{inApp ? "Ranking de la bolsa de premios" : "Bolsa de premios"}</h2>
              </div>
              <div className="p-5">
                {prizes === "error" ? <p className="text-sm text-muted">No hemos podido cargar la bolsa de premios. Inténtalo de nuevo en unos minutos.</p> : <PrizeBoard info={prizes} audience="org" servicePct={pct} />}
              </div>
            </section>
          )}
          {!approveOnTop && (
            <Panel className="order-6 md:order-none">
              <span id="decision" className="block scroll-mt-20" aria-hidden="true" />
              <SectionTitle icon="check">Tu decisión sobre la campaña</SectionTitle>
              {decide}
            </Panel>
          )}
          <Panel className="order-4 md:order-none">
            <SectionTitle icon="stats">Resultados</SectionTitle>
            <CampaignPerformance videos={approvedFull} servicePct={pct} showCpm={false} measureDays={flow.bonus_day} names={Object.fromEntries(creators.map((x) => [x.user_id, x.display_name ?? "Creador"]))} />
          </Panel>
          <Panel className="order-5 md:order-none">
            <SectionTitle icon="videos">Brief para los creadores</SectionTitle>
            <p className="whitespace-pre-wrap text-sm text-foreground/80">{c.brief || "Sin brief todavía."}</p>
            {(c.sound_url || c.material_url) && (
              <div className="mt-3 flex flex-wrap gap-2">
                {c.sound_url && <a href={c.sound_url} target="_blank" rel="noreferrer" className="btn-secondary min-h-11 text-xs"><Icon name={platformOf(c.sound_url).icon} size={12} /> Sound</a>}
                {c.material_url && <a href={c.material_url} target="_blank" rel="noreferrer" className="btn-secondary min-h-11 text-xs"><Icon name="external" size={12} /> Material</a>}
              </div>
            )}
            {c.rules && (
              <ul className="mt-3 space-y-1 text-xs text-foreground/80">
                {c.rules.split("\n").filter((r) => r.trim()).map((r, i) => <li key={i} className="flex gap-2"><Icon name="check" size={12} className="mt-0.5 shrink-0 text-brand" /><span className="min-w-0 [overflow-wrap:anywhere]">{r}</span></li>)}
              </ul>
            )}
            {c.hashtags?.length ? <p className="mt-3 text-xs text-foreground/80">Hashtags y menciones obligatorias: <strong className="text-foreground [overflow-wrap:anywhere]">{tagsText(c.hashtags)}</strong></p> : null}
            {targetText(c) && <p className="mt-3 text-xs text-foreground/80">Pueden participar: <strong className="text-foreground">{targetText(c)}</strong></p>}
            {(Object.entries(parseFormatBriefs(c.format_briefs)) as [Format, { brief?: string; video_url?: string; sound_url?: string }][]).map(([f, b]) => (
              <div key={f} className="mt-3 rounded-lg bg-foreground/[0.03] px-3 py-2 text-xs">
                <p className="flex items-center gap-1.5 font-semibold"><FormatIcon format={f} size={14} /> {FORMAT_INFO[f].label}</p>
                {b.brief && <p className="mt-1 whitespace-pre-wrap text-foreground/80">{b.brief}</p>}
                {b.video_url && <a href={b.video_url} target="_blank" rel="noreferrer" className="mt-1 inline-flex min-h-11 items-center gap-1 font-semibold text-brand hover:underline"><Icon name="external" size={12} /> Vídeo de ejemplo</a>}
                {b.sound_url && <a href={b.sound_url} target="_blank" rel="noreferrer" className="ml-3 mt-1 inline-flex min-h-11 items-center gap-1 font-semibold text-brand hover:underline"><Icon name="external" size={12} /> Sonido de este formato</a>}
              </div>
            ))}
          </Panel>
          {!inApp && (
            <details className="vz-app-card order-7 px-5 py-4 text-sm md:order-none">
              <summary className="cursor-pointer font-semibold">¿Cómo funciona esta campaña?</summary>
              <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-foreground/80">
                <li>{ritmyaPicks ? "Ritmya elige a los creadores entre los que proponen su precio." : "Los creadores proponen su precio por vídeo: lo aceptas, haces una contraoferta o lo rechazas."}</li>
                <li>{`Cada creador aceptado publica un vídeo en TikTok con tu sound${c.delivery_days ? ` en ${c.delivery_days} día${c.delivery_days === 1 ? "" : "s"}` : ""} y pega el enlace.`}</li>
                <li>{ritmyaReviews ? "Ritmya comprueba cada vídeo; si está bien, su precio se descuenta del presupuesto." : "Compruebas cada vídeo («Publicación correcta» o «No cumple»): al darlo por bueno, su precio se descuenta del presupuesto."}</li>
                <li>Al terminar la campaña, los 3 vídeos con mejor rendimiento reciben un premio; lo que no se reparte vuelve a tu saldo.</li>
              </ol>
            </details>
          )}
        </div>
      </div>
    </>
  );
}

/**
 * «Te quedan 31 h para aprobar o rechazar; si no, se aprueba solo» (review_hours desde review_from, como
 * review_due_videos); pasado el plazo, que se aprobará en la próxima pasada. Sin plazo (0 horas), null.
 */
function reviewHoursText(from: string, reviewHours: number): string | null {
  if (!(reviewHours > 0)) return null;
  const h = Math.ceil((new Date(from).getTime() + reviewHours * 3_600_000 - Date.now()) / 3_600_000);
  return h > 0 ? `Te quedan ${h} h para aprobar o rechazar; si no, se aprueba solo` : `Plazo de revisión de ${reviewHours} h vencido: se aprueba solo en la próxima revisión automática`;
}

/**
 * Plazo para entregar el vídeo de un creador aceptado, solo para enseñarlo: «Quedan 30 h» (o «Quedan 3 días»),
 * «Venció hace 5 días» y la parte del plazo ya consumida (0–1). El plazo empieza al aceptarlo (`decided_at`) o, si no
 * consta, `delivery_days` antes del vencimiento; si no se sabe, la barra va vacía hasta que vence.
 */
function deliveryCountdown(deadlineAt: string, decidedAt: string | null, deliveryDays: number | null): { text: string; past: boolean; used: number } {
  const end = new Date(deadlineAt).getTime();
  const now = Date.now();
  const decided = decidedAt ? new Date(decidedAt).getTime() : NaN;
  const start = Number.isFinite(decided) && decided < end ? decided : deliveryDays ? end - deliveryDays * 86_400_000 : NaN;
  const left = end - now;
  if (left > 0) {
    const used = Number.isFinite(start) && end > start ? Math.min(1, Math.max(0, (now - start) / (end - start))) : 0;
    const h = Math.ceil(left / 3_600_000);
    return { text: h > 48 ? `Quedan ${Math.floor(h / 24)} días` : `Quedan ${h} h`, past: false, used };
  }
  const h = Math.floor(-left / 3_600_000);
  const d = Math.floor(h / 24);
  return { text: d >= 1 ? `Venció hace ${d} día${d === 1 ? "" : "s"}` : h >= 1 ? `Venció hace ${h} h` : "Acaba de vencer", past: true, used: 1 };
}
