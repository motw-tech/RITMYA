import { reviewLink } from "@/lib/publication";
import { campaignServicePct } from "@/lib/campaign-service";
import Link from "next/link";
import { OnBehalfForms } from "../OnBehalfForms";
import { notFound } from "next/navigation";
import { Card, PageTitle } from "@/components/app/ui";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { CAMPAIGN_STATUS } from "@/lib/org-types";
import { applicationStatusOf, VIDEO_STATUS, videoPrice } from "@/lib/economics";
import { campaignBudget } from "@/lib/campaign-flow";
import { formatMoney, formatNumber } from "@/lib/pricing";
import { primaryAccount } from "@/lib/creators";
import { PrivateFileLink } from "../../dinero/AdminMoneyForms";
import { CampaignPerformance } from "@/components/app/CampaignPerformance";
import { PublicationPanel } from "@/components/app/PublicationPanel";
import { AdjustApplicationAdmin, ApplicationDecision, DeleteCampaignButton, EditCampaignForm, ReleaseCommitmentAdmin, RemoveCreatorAdmin, StatusButtons, StrikeAdmin, VideoReview } from "../CampaignForms";
import { budgetUsedCents, canRequestChanges, isOverdue, overdueExit } from "@/lib/campaign-rules";
import { ClientTabs, TabLink, TabPanel } from "@/components/app/ClientTabs";
import { CampaignEndAdmin, CollabStageAdmin, CollabStepAdmin, OfferVideosAdmin, ReadmitCreatorAdmin, ReopenVideoAdmin, ReverseVideoAdmin } from "../OverrideForms";
import { BudgetRequestButtons, CampaignReviewButtons, ChangeRequestButtons } from "../RevisionButtons";
import { FIELD_LABEL, MIN_BRIEF, type ChangeField } from "@/lib/campaign-form";
import { platformLabel } from "@/lib/platforms";
import { todayMadrid } from "@/lib/creator/rules";
import { History } from "../../actividad/History";
import { must } from "@/lib/must";
import { fetchAll, inChunks } from "@/lib/paginate";
import type { CreatorAccount } from "@/lib/database.types";
import { formatDateEs, formatDateTimeEs } from "@/lib/dates";
import { formatPct } from "@/lib/format";
import { campaignSpentShownCents, creatorNetCents, creatorShareCents, toOrgGross, toOrgPrice } from "@/lib/economics";
import { viewOnLabel } from "@/lib/platforms";
import { getCampaignFlow } from "@/lib/campaign-settings";
import { campaignPrizeInfo } from "@/lib/prize-data";
import { PrizeBoard } from "@/components/app/PrizeBoard";
import { hasPermission } from "@/lib/admin-permissions";
import { campaignServices, contentTypeInfo, SERVICE_INFO, SERVICE_KEYS } from "@/lib/campaign-services";
import { CampaignServiceBadges, CampaignFormatBadges } from "@/components/app/campaign/CampaignTypeBadge";
import { campaignFormats, cpmsForFormats, defaultFormatCpms, FORMAT_INFO, formatLabel, parseCpmByFormat, rangeText, usesFormatCpm } from "@/lib/campaign-formats";
import { MIN_PRICE_CENTS } from "@/lib/cpm-tiers";
import { isoToMadridLocal } from "@/lib/events";
import { getPricingParams } from "@/lib/config";

// Pegar el enlace en nombre del creador lee el vídeo y abre enlaces cortos: más que el límite por defecto.
export const maxDuration = 60;

type AdminTab = "propuestas" | "creadores" | "videos";
const ADMIN_TABS: { key: AdminTab; label: string }[] = [
  { key: "propuestas", label: "Propuestas" },
  { key: "creadores", label: "Creadores dentro" },
  { key: "videos", label: "Vídeos" },
];

export default async function AdminCampaignDetail({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ aviso?: string; t?: string }> }) {
  const s = await requireRole("admin");
  // Sin «Gestionar campañas…» el admin solo consulta; la bolsa se cambia con «Mover dinero».
  const canManage = hasPermission(s.profile, "platform.manage");
  const canMoney = hasPermission(s.profile, "money.adjust");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { aviso, t: tabParam } = await searchParams;
  const admin = createAdminClient();
  // Todas las filas (paginando, #auditoría I9): PostgREST corta a 1000 sin avisar. Desempate por id.
  // También las propuestas de cambio y de ampliación pendientes (las mismas que en la bandeja).
  const [cRes, apps, videos, flow, changesRes, budgetReqRes] = await Promise.all([
    admin.from("campaigns").select("*").eq("id", id).maybeSingle(),
    fetchAll((from, to) => admin.from("campaign_applications").select("*").eq("campaign_id", id).order("created_at").order("id").range(from, to)),
    fetchAll((from, to) => admin.from("campaign_videos").select("*").eq("campaign_id", id).order("created_at", { ascending: false }).order("id").range(from, to)),
    getCampaignFlow(),
    admin.from("campaign_change_requests").select("id, changes, note, created_at").eq("campaign_id", id).eq("status", "pending").order("created_at"),
    admin.from("campaign_budget_requests").select("id, amount_cents, note, created_at").eq("campaign_id", id).eq("status", "pending").order("created_at"),
  ]);
  const changeRequests = must(changesRes, "cambios propuestos") ?? [];
  const budgetRequests = must(budgetReqRes, "ampliaciones de presupuesto") ?? [];
  const c = must(cRes, "campaña");
  if (!c) notFound();
  // Colaboraciones: guiones y borradores enviados, para decidirlos desde aquí (21/12/2026).
  const collabSteps = c.collab_type ? must(await admin.from("collab_steps").select("id, application_id, kind, piece, body, file_path, created_at").eq("campaign_id", c.id).eq("status", "submitted").order("created_at"), "pasos de la colaboración") ?? [] : [];
  const creatorIds = [...new Set([...apps.map((a) => a.creator_id), ...videos.map((v) => v.creator_id)])];
  // Una sola ronda: creadores por lotes de 200 ids (#auditoría I8), bolsa y solo el saldo de la organización de la
  // campaña (no org_balances() de todas).
  const [creatorRows, accountRows, budget, orgRes, balanceRes, prizes, feeRes, campaignTxs, pricing] = await Promise.all([
    inChunks(creatorIds, (ids) => admin.from("creators").select("user_id, display_name, suggested_price_cents, price_cents, audience_country, review_status").in("user_id", ids)),
    inChunks(creatorIds, (ids) => admin.from("creator_accounts").select("*").in("creator_id", ids)),
    campaignBudget(c.id),
    admin.from("organizations").select("id, name, service_pct, status").eq("id", c.org_id).maybeSingle(),
    admin.rpc("org_balance", { p_org: c.org_id }),
    // Bolsa de premios: ranking, premios e incidencias de vídeos sin medir. Si falla, se dice en su tarjeta.
    campaignPrizeInfo(c).catch(() => "error" as const),
    // Cuota de los servicios contratados (se cobra al publicarla, una sola vez).
    c.service_fee_cents > 0 ? admin.from("org_transactions").select("amount_cents, created_at").eq("campaign_id", c.id).eq("kind", "service_fee").maybeSingle() : Promise.resolve({ data: null, error: null }),
    // Cargos de la campaña, para «Gastado» redondeado cargo a cargo como Saldo (pregunta 3 de Codex).
    fetchAll((from, to) => admin.from("org_transactions").select("kind, amount_cents, budget_used_cents").eq("campaign_id", c.id).in("kind", ["charge", "adjustment"]).order("id").range(from, to)),
    getPricingParams(),
  ]);
  const feeTx = must(feeRes, "cuota de servicios");
  const services = campaignServices(c);
  const org = must(orgRes, "organización");
  // Precios como los ve el artista (con el % de la campaña dentro, fijado al crearla); el neto, al lado (13/11/2026).
  const svc = await campaignServicePct(c.id, Number(org?.service_pct ?? 0));
  const gp = (cents: number | null | undefined) => formatMoney(toOrgPrice(cents ?? null, svc));
  // Un precio de la bolsa visto por los dos lados: lo que pacta el creador y lo que le llega sin la comisión de Ritmya.
  const cp = (cents: number | null | undefined, a: { markup_pct?: number | null; creator_fee_pct?: number | null } | undefined) =>
    `precio del creador ${formatMoney(creatorShareCents(cents ?? null, a?.markup_pct))} · le llegan ${formatMoney(creatorNetCents(cents ?? null, a?.markup_pct, a?.creator_fee_pct))}`;
  const balance = Number(must(balanceRes, "saldo de la organización") ?? 0);
  const orgLocked = apps.some((a) => a.status === "accepted") || budget.spent_cents > 0 || budget.charges_cents > 0;
  // La lista de organizaciones (solo id y nombre) hace falta únicamente si la campaña aún puede cambiar de organización.
  const orgs = orgLocked ? [] : await fetchAll((from, to) => admin.from("organizations").select("id, name, service_pct").order("name").order("id").range(from, to));
  const orgOptions = (orgLocked || !orgs.length ? (org ? [org] : []) : orgs).map((o) => ({ id: o.id, name: o.name, service_pct: o.id === c.org_id ? svc : Number(o.service_pct), balance_cents: o.id === c.org_id ? balance : undefined }));
  const st = CAMPAIGN_STATUS[c.status];
  const creators = new Map(creatorRows.map((x) => [x.user_id, x]));
  const accByCreator = new Map<string, CreatorAccount[]>();
  for (const a of accountRows as CreatorAccount[]) accByCreator.set(a.creator_id, [...(accByCreator.get(a.creator_id) ?? []), a]);
  const appById = new Map(apps.map((a) => [a.id, a]));
  const cr = (uid: string) => creators.get(uid);
  const orgPaused = org?.status === "paused";
  // Fuera de plazo con la misma regla que la bandeja (application_overdue): vídeos de esa propuesta que cuenten,
  // campaña aprobada o en marcha, organización no pausada y creador aprobado.
  const now = new Date();
  const overdue = (a: (typeof apps)[number]) => !orgPaused && cr(a.creator_id)?.review_status === "approved" && isOverdue(a, videos.filter((v) => v.application_id === a.id), now, c.status);
  // Comprometido: aprobados aún sin pagar (abono al publicar), bonus reservados y la reserva de la bolsa de premios.
  // Bolsa − gastado − pendiente − comprometido = libre.
  // Mínimo de la bolsa al editarla (admin_set_campaign_budget): gastado + comprometido + vídeos en revisión, sin la
  // reserva de premios (la bolsa nueva reserva su propio % de premios, lo comprueba la base de datos).
  const usedCents = budgetUsedCents({ ...budget, prize_reserved_cents: 0 }) + budget.pending_cents;
  // Comprometido en total (Joan, 18/12/2026): gastado + aceptados sin vídeo + vídeos en revisión + bonus y premios reservados.
  const committedCents = budgetUsedCents(budget) + budget.pending_cents;
  // CPM por formato (13/11/2026): el guardado o, para publicarla, los de Parámetros.
  const formatCpms = parseCpmByFormat(c.cpm_by_format);
  const reviewCpms = usesFormatCpm(c) && campaignFormats(c).length ? cpmsForFormats(campaignFormats(c), formatCpms, pricing) : undefined;
  const showChange = (k: string, v: unknown) => {
    if (v == null || v === "") return "—";
    if (k === "platforms" && Array.isArray(v)) return v.map((x) => platformLabel(String(x))).join(", ") || "—";
    if (k === "content_type") return contentTypeInfo(String(v)).label;
    if (k === "formats" && Array.isArray(v)) return v.map((x) => formatLabel(String(x))).join(", ") || "—";
    if (k.endsWith("_cents") && typeof v === "number") return formatMoney(v);
    const t = String(v);
    return t.length > 140 ? `${t.slice(0, 140)}…` : t;
  };


  // Pestañas como en el panel del artista (21/12/2026).
  const pendingApps = apps.filter((a) => a.status === "requested" || a.status === "countered");
  const acceptedApps = apps.filter((a) => a.status === "accepted");
  const closedApps = apps.filter((a) => a.status !== "requested" && a.status !== "countered" && a.status !== "accepted");
  const videoGroups = [
    { key: "review", label: "Por revisar", open: true, items: videos.filter((v) => v.status === "submitted") },
    { key: "pubcheck", label: "Publicación por revisar", open: true, items: videos.filter((v) => v.status === "approved" && v.publication_status === "submitted") },
    { key: "topublish", label: "Aprobados, pendientes de publicar o de verificar", open: true, items: videos.filter((v) => v.status === "approved" && v.publication_status !== "verified" && v.publication_status !== "submitted") },
    { key: "published", label: "Publicados", open: true, items: videos.filter((v) => v.status === "approved" && v.publication_status === "verified") },
    { key: "changes", label: "Rehaciendo (se pidieron cambios)", open: true, items: videos.filter((v) => v.status === "changes_requested") },
    { key: "closed", label: "Rechazados, anulados y sustituidos", open: false, items: videos.filter((v) => !["submitted", "approved", "changes_requested"].includes(v.status)) },
  ];
  const tabCounts: Record<AdminTab, number> = { propuestas: pendingApps.length, creadores: acceptedApps.length, videos: videoGroups[0].items.length + videoGroups[1].items.length };
  const tab: AdminTab = (ADMIN_TABS.map((x) => x.key) as string[]).includes(tabParam ?? "") ? (tabParam as AdminTab) : tabCounts.videos ? "videos" : pendingApps.length ? "propuestas" : "creadores";
  const appRow = (a: (typeof apps)[number]) => {
    const x = cr(a.creator_id);
    const main = primaryAccount(accByCreator.get(a.creator_id) ?? []);
    const as = applicationStatusOf(a);
    return (
                <div key={a.id} className="py-3 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link href={`/app/admin/creadores/${a.creator_id}`} className="font-medium hover:underline">{x?.display_name ?? "Creador"}</Link>
                    <span className={`badge ${as.light}`}>{as.label}</span>
                    <span className="text-xs text-muted">{main ? `@${main.handle} · ${formatNumber(main.median_views_30d)} views` : ""} {a.band_min_cents != null && a.band_max_cents != null ? ` · su rango ${rangeText(toOrgPrice(a.band_min_cents, svc), toOrgPrice(a.band_max_cents, svc))} para el artista` : ""}</span>
                  </div>
                  <div className="mt-1 grid gap-y-0.5 text-xs text-muted">
                    <span>{a.format ? `${formatLabel(a.format)} · propone` : "Propone"}: <strong className="text-foreground">{gp(a.proposed_cents)}</strong> para el artista · {cp(a.proposed_cents, a)}</span>
                    {a.counter_cents != null && <span>Contraoferta: <strong className="text-foreground">{gp(a.counter_cents)}</strong> para el artista · {cp(a.counter_cents, a)}{a.counter_note ? ` (${a.counter_note})` : ""}</span>}
                    {a.agreed_cents != null && <span>Acordado: <strong className="text-ok">{gp(a.agreed_cents)}</strong> para el artista · {cp(a.agreed_cents, a)}</span>}
                  </div>
                  {a.videos_allowed > 1 && <p className="mt-1 text-xs text-muted">Vídeos pactados: <strong className="text-foreground">{a.videos_allowed}</strong> · {videos.filter((v) => v.application_id === a.id && v.status === "approved").length} aprobados</p>}
                  {a.message && <p className="mt-1 text-xs text-muted">«{a.message}»</p>}
                  {a.status === "accepted" && a.deadline_at && (
                    <p className={`mt-1 text-xs ${overdue(a) ? "font-semibold text-danger" : "text-muted"}`}>
                      Plazo para entregar el vídeo: {formatDateTimeEs(a.deadline_at)}{overdue(a) ? " · FUERA DE PLAZO" : ""}
                      {overdue(a) && overdueExit(a, flow.extend_window_hours).exitAt ? ` · sale solo de la campaña el ${formatDateTimeEs(overdueExit(a, flow.extend_window_hours).exitAt!)} si no se le da más plazo` : ""}
                    </p>
                  )}
                  {(a.status === "removed" || a.status === "rejected") && a.counter_note && <p className="mt-1 text-xs text-danger">Motivo: {a.counter_note}</p>}
                  {canManage && <div className="mt-2 flex flex-wrap items-center gap-2">
                    <ApplicationDecision id={a.id} campaignId={c.id} status={a.status} expectedCents={a.status === "countered" ? a.counter_cents : a.proposed_cents} priceLabel={gp(a.status === "countered" ? a.counter_cents : a.proposed_cents)} minCents={toOrgPrice(Math.max(MIN_PRICE_CENTS, a.band_min_cents ?? MIN_PRICE_CENTS), svc)} floorCents={toOrgPrice(flow.block_below_range && a.band_min_cents != null ? Math.max(MIN_PRICE_CENTS, a.band_min_cents) : MIN_PRICE_CENTS, svc)} maxCents={a.band_max_cents != null ? toOrgPrice(a.band_max_cents, svc) : null} startCents={toOrgPrice(a.proposed_cents, svc)} />
                    {a.status === "accepted" && <AdjustApplicationAdmin id={a.id} campaignId={c.id} deadlineLocal={isoToMadridLocal(a.deadline_at)} format={a.format} formats={[...new Set([...campaignFormats(c), ...(a.format ? [a.format] : [])])].map((f) => ({ value: f, label: formatLabel(f) }))} />}
                    {a.status === "accepted" && c.kind !== "macro" && <OfferVideosAdmin applicationId={a.id} campaignId={c.id} defaultEur={a.agreed_cents != null ? toOrgPrice(a.agreed_cents, svc) / 100 : null} format={a.format} formats={campaignFormats(c).map((f) => ({ value: f, label: formatLabel(f) }))} days={c.delivery_days ?? 3} />}
                    {a.status === "accepted" && <RemoveCreatorAdmin id={a.id} campaignId={c.id} />}
                    {a.status === "accepted" && <StrikeAdmin creatorId={a.creator_id} campaignId={c.id} canPenalize={canMoney} />}
                    {/* Ritmya puede meterle siempre (baja, rechazo, retirada o pendiente; sin límites de la campaña). */}
                    {a.status !== "accepted" && <ReadmitCreatorAdmin applicationId={a.id} campaignId={c.id} defaultEur={(() => { const n = a.agreed_cents ?? a.counter_cents ?? a.proposed_cents; return n != null ? toOrgPrice(n, svc) / 100 : null; })()} />}
                    {a.status === "accepted" && c.collab_type && <CollabStageAdmin applicationId={a.id} campaignId={c.id} stage={a.collab_stage} dueLocal={isoToMadridLocal(a.stage_due_at ?? new Date(now.getTime() + 86_400_000).toISOString())} />}
                  </div>}
                  {a.status === "accepted" && c.collab_type && a.collab_stage && <p className="mt-1 text-xs text-muted">Colaboración: vídeo {a.collab_piece} · paso «{({ script: "guion", draft: "borrador", publish: "publicar" } as Record<string, string>)[a.collab_stage] ?? a.collab_stage}»{a.stage_due_at ? ` hasta el ${formatDateTimeEs(a.stage_due_at)}` : ""}{a.stage_expired_at ? " · VENCIDO" : ""}</p>}
                  {collabSteps.filter((st) => st.application_id === a.id).map((st) => (
                    <div key={st.id} className="mt-2 rounded-lg border border-border bg-background p-2 text-xs">
                      <p className="font-semibold">{st.kind === "script" ? "Guion" : "Borrador"} del vídeo {st.piece}, enviado el {formatDateTimeEs(st.created_at)}</p>
                      {st.body && <p className="mt-1 whitespace-pre-wrap text-muted">{st.body}</p>}
                      {st.file_path && <p className="mt-1"><PrivateFileLink path={st.file_path} label="Ver archivo" /></p>}
                      {canManage && <div className="mt-2"><CollabStepAdmin stepId={st.id} campaignId={c.id} /></div>}
                    </div>
                  ))}
                </div>
    );
  };
  const videoRow = (v: (typeof videos)[number]) => {
    const vs = VIDEO_STATUS[v.status];
    const app = v.application_id ? appById.get(v.application_id) : undefined;
    const price = videoPrice(v, app);
    return (
                <div key={v.id} className="py-3 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link href={`/app/admin/creadores/${v.creator_id}`} className="font-medium hover:underline">{cr(v.creator_id)?.display_name ?? "Creador"}</Link>
                    <span className={`badge ${vs.light}`}>{vs.label}</span>
                    <span className="text-xs text-muted">{formatDateTimeEs(v.created_at)}</span>
                    {reviewLink(v) && <a href={reviewLink(v)!} target="_blank" rel="noreferrer" className="text-xs text-brand hover:underline">{viewOnLabel(reviewLink(v)!)} ↗</a>}
                    {v.file_path && <span className="text-xs"><PrivateFileLink path={v.file_path} label="Ver archivo" /></span>}
                  </div>
                  {v.caption && <p className="mt-1 text-xs text-muted">«{v.caption}»</p>}
                  <p className="mt-1 text-xs text-muted">{price != null ? `${gp(price)} por vídeo para el artista · ${cp(price, app)}` : "Sin propuesta aceptada en esta campaña: no se puede aprobar"}{v.org_comment ? ` · comentario: ${v.org_comment}` : ""}</p>
                  {canManage && <div className="mt-2"><VideoReview id={v.id} campaignId={c.id} status={v.status} priceLabel={price != null ? gp(price) : undefined} creatorName={cr(v.creator_id)?.display_name ?? undefined} payOn={flow.pay_on} changesBlocked={canRequestChanges(v.status, c, todayMadrid()) ?? undefined} canApprove={canMoney} /></div>}
                  {/* Aprobado sin pagar ni verificar (abono al publicar): si no se va a publicar, se libera lo comprometido (#F2). */}
                  {canManage && v.status === "approved" && !v.earning_id && !v.payment_pending_at && v.publication_status !== "verified" && <div className="mt-2"><ReleaseCommitmentAdmin videoId={v.id} campaignId={c.id} priceLabel={price != null ? gp(price) : undefined} /></div>}
                  {/* Ritmya anula una aprobación cuando sea y vuelve a revisar un vídeo rechazado o anulado (21/12/2026). */}
                  {canManage && canMoney && v.status === "approved" && <div className="mt-2"><ReverseVideoAdmin videoId={v.id} campaignId={c.id} priceLabel={price != null ? gp(price) : undefined} /></div>}
                  {canManage && (v.status === "rejected" || v.status === "cancelled") && <div className="mt-2"><ReopenVideoAdmin videoId={v.id} campaignId={c.id} /></div>}
                  <PublicationPanel v={v} by="admin" light readOnly={!canManage} canMoney={canMoney} />
                </div>
    );
  };

  return (
    <>
      <PageTitle
        title={c.name}
        back={{ href: "/app/admin/campanas", label: "Campañas" }}
        meta={[
          { label: "Organización", value: org ? <Link href={`/app/admin/artistas/${c.org_id}`} className="hover:underline">{org.name}</Link> : "—" },
          { label: "Canción", value: [c.artist_name, c.song_title].filter(Boolean).join(" – ") || "—" },
          { label: "Fechas", value: c.start_date ? `${formatDateEs(c.start_date)} → ${c.end_date ? formatDateEs(c.end_date) : "…"}` : "Sin publicar" },
        ]}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <span className={`badge ${st.light}`}>{st.label}</span>
            <CampaignFormatBadges c={c} tone="bg-border text-muted" />
            <CampaignServiceBadges c={c} tone="bg-brand-soft text-brand" />
            {/* Informe imprimible (reunión del 06/11/2026): resaltado cuando la campaña ha terminado. */}
            <Link href={`/app/admin/campanas/${c.id}/informe`} className={c.status === "finished" ? "btn-primary" : "btn-ghost"}>Informe de la campaña</Link>
          </div>
        }
      />

      {!canManage && <p role="status" className="mb-4 rounded-lg border border-border bg-surface px-4 py-3 text-sm text-muted">Solo puedes consultar: no tienes el permiso «Gestionar campañas, creadores y vinculaciones».</p>}
      {aviso && <p role="status" className="mb-6 rounded-[var(--radius-card)] border border-border bg-surface p-4 text-sm">{aviso.slice(0, 500)}</p>}
      {orgPaused && <p role="status" className="mb-6 rounded-[var(--radius-card)] border border-border bg-surface p-4 text-sm text-warn">La organización está en pausa: mientras lo esté, sus campañas no admiten creadores ni corren sus plazos.</p>}
      {/* Cifras como las ve el artista (total del artista, con su % de servicio dentro) y debajo el neto para influencers. */}
      <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          ["Presupuesto · total del artista", c.budget_cents != null ? formatMoney(toOrgGross(c.budget_cents, svc)) : "Sin tope", c.budget_cents != null ? `neto para influencers ${formatMoney(c.budget_cents)}` : ""],
          ["Gastado · total del artista", formatMoney(campaignTxs.some((t) => t.kind === "charge" && t.budget_used_cents != null && -t.amount_cents !== t.budget_used_cents) ? toOrgGross(budget.spent_cents, svc) : campaignSpentShownCents(campaignTxs, svc)), `neto para influencers ${formatMoney(budget.spent_cents)}`],
          // Comprometido (Joan, 18/12/2026): todo lo que ya no está libre en la bolsa.
          ["Comprometido · total del artista", formatMoney(toOrgGross(committedCents, svc)), `gastado, aceptados sin vídeo, vídeos en revisión, bonus y premios reservados${budget.free_cents != null ? ` · libre ${formatMoney(toOrgGross(Math.max(0, budget.free_cents), svc))}` : ""}`],
          ["Pendiente de aprobar · total del artista", `${formatMoney(toOrgGross(budget.pending_cents, svc))} · ${budget.pending_videos} vídeo(s)`, `neto para influencers ${formatMoney(budget.pending_cents)}`],
        ].map(([l, v, n]) => (
          <div key={l} className="card py-4"><p className="text-xs uppercase tracking-wide text-muted">{l}</p><p className="mt-1 text-xl font-bold">{v}</p>{n && <p className="mt-0.5 text-xs text-muted">{n}</p>}</div>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-4">
          <Card title="Estado">
            <p className="mb-3 text-sm text-muted">{st.hint}{c.org_decided_at ? ` · decidido el ${formatDateTimeEs(c.org_decided_at)}` : ""}</p>
            {canManage && <StatusButtons id={c.id} status={c.status} orgPaused={orgPaused} />}
            {/* Sin el tope de un mes y también terminada o cancelada (la reabre). */}
            {canManage && ["approved", "active", "paused", "finished", "cancelled"].includes(c.status) && <div className="mt-2"><CampaignEndAdmin campaignId={c.id} closed={c.status === "finished" || c.status === "cancelled"} endDate={c.end_date} today={todayMadrid()} /></div>}
            {/* Propuesta por la organización: se publica o se devuelve aquí, igual que desde la bandeja. */}
            {canManage && c.status === "pending_review" && (
              <div className="mt-3">
                {c.review_note && <p className="mb-2 text-xs text-muted">Le pediste: «{c.review_note}»</p>}
                <CampaignReviewButtons id={c.id} warning={orgPaused ? "La organización está en pausa: mientras lo esté, la campaña no admite creadores ni corren sus plazos. ¿Publicarla igualmente?" : undefined} formatCpms={reviewCpms} />
              </div>
            )}
            {/* Servicios de Ritmya contratados por la organización (reunión del 06/11/2026). */}
            {(services.select || services.trend || services.review || c.service_fee_cents > 0) && (
              <div className="mt-4 rounded-lg border border-border bg-background px-3 py-2 text-sm">
                <p className="text-xs font-semibold uppercase tracking-wide text-muted">Servicios de Ritmya</p>
                <ul className="mt-1 space-y-0.5">
                  {SERVICE_KEYS.filter((k) => services[k]).map((k) => (<li key={k}>{SERVICE_INFO[k].label}</li>))}
                </ul>
                {c.service_fee_cents > 0 && <p className="mt-1 text-xs text-muted">Cuota: {formatMoney(c.service_fee_cents)} · {feeTx ? `cobrada el ${formatDateTimeEs(feeTx.created_at)}` : "se cobra al saldo de la organización al publicarla"}.</p>}
                {services.select && <p className="mt-1 text-xs text-muted">Las propuestas de los creadores las decides tú: la organización las ve sin poder decidirlas.</p>}
                {services.review && <p className="mt-1 text-xs text-muted">Los vídeos y las publicaciones los decides tú: la organización los ve sin poder decidirlos.</p>}
                {services.trend && <p className="mt-1 text-xs font-semibold text-warn">Ritmya tiene que crear el trend{(c.brief ?? "").trim().length < MIN_BRIEF ? ": escribe el brief en «Datos de la campaña» antes de publicarla." : "."}</p>}
              </div>
            )}
            {c.org_note && (
              <div className="mt-4 rounded-lg border border-border bg-background px-3 py-2 text-sm">
                <p className="text-xs font-semibold uppercase tracking-wide text-muted">Nota de la organización</p>
                <p className="mt-1 whitespace-pre-wrap">{c.org_note}</p>
              </div>
            )}
          </Card>

          {(changeRequests.length > 0 || budgetRequests.length > 0) && (
            <Card title="Pendiente de decidir de la organización">
              {changeRequests.map((r) => (
                <div key={r.id} className="border-b border-border py-2.5 text-sm last:border-0">
                  <div className="flex flex-wrap items-center gap-3">
                    <p className="min-w-0 flex-1 text-xs text-muted">Cambios propuestos el {formatDateTimeEs(r.created_at)}{r.note ? ` · «${r.note}»` : ""}</p>
                    {canManage && <ChangeRequestButtons id={r.id} />}
                  </div>
                  <ul className="mt-1 space-y-0.5 text-xs">
                    {Object.entries(r.changes as Record<string, { from: unknown; to: unknown }>).map(([k, v]) => (
                      <li key={k}><strong>{FIELD_LABEL[k as ChangeField] ?? k}:</strong> <span className="text-muted line-through">{showChange(k, v.from)}</span> → {showChange(k, v.to)}</li>
                    ))}
                  </ul>
                </div>
              ))}
              {budgetRequests.map((b) => (
                <div key={b.id} className="flex flex-wrap items-center gap-3 border-b border-border py-2.5 text-sm last:border-0">
                  <div className="min-w-0 flex-1">
                    <p>Ampliación de presupuesto de <strong>{formatMoney(toOrgGross(b.amount_cents, svc))}</strong> (total del artista) · neto para influencers {formatMoney(b.amount_cents)}</p>
                    <p className="text-xs text-muted">{formatDateTimeEs(b.created_at)} · se aplica sola al registrar el ingreso{b.note ? ` · «${b.note}»` : ""}</p>
                  </div>
                  {canManage && <BudgetRequestButtons id={b.id} canApply={canMoney} />}
                </div>
              ))}
            </Card>
          )}

          {/* Como el artista (21/12/2026): propuestas, creadores dentro y vídeos por estado, en pestañas. */}
          <section className="card">
            <ClientTabs initial={tab}>
              <nav aria-label="Secciones de la campaña" className="flex gap-5 overflow-x-auto border-b border-border">
                {ADMIN_TABS.map((tb) => (
                  <TabLink key={tb.key} k={tb.key} href={`/app/admin/campanas/${c.id}?t=${tb.key}`} className="-mb-px flex min-h-11 shrink-0 items-center gap-1.5 border-b-[3px] py-2.5 text-sm font-semibold transition" activeClassName="border-brand text-foreground" idleClassName="border-transparent text-muted hover:text-foreground">
                    {tb.label}
                    {tabCounts[tb.key] > 0 && <span className={`rounded-full px-1.5 text-[11px] ${tb.key === "videos" ? "bg-brand text-on-brand" : "bg-foreground/[0.07] text-foreground/80"}`}>{tabCounts[tb.key]}</span>}
                  </TabLink>
                ))}
              </nav>
              <div className="pt-4">
                <TabPanel k="propuestas">
                  {services.select && <p className="mb-3 text-xs text-muted">Ritmya elige los creadores de esta campaña (la organización solo ve las propuestas).</p>}
                  {pendingApps.length ? <div className="divide-y divide-border">{pendingApps.map(appRow)}</div> : <p className="text-sm text-muted">No hay propuestas pendientes.</p>}
                  {closedApps.length > 0 && (
                    <details className="mt-4">
                      <summary className="min-h-11 cursor-pointer py-2 text-xs text-muted">Cerradas ({closedApps.length}): rechazadas, retiradas o dadas de baja</summary>
                      <div className="divide-y divide-border">{closedApps.map(appRow)}</div>
                    </details>
                  )}
                </TabPanel>
                <TabPanel k="creadores">
                  {acceptedApps.length ? <div className="divide-y divide-border">{acceptedApps.map(appRow)}</div> : <p className="text-sm text-muted">Todavía no hay creadores dentro.</p>}
                </TabPanel>
                <TabPanel k="videos">
                  {videos.length ? (
                    <div className="space-y-5">
                      {videoGroups.map((g) =>
                        g.items.length ? (
                          g.open ? (
                            <div key={g.key}>
                              <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">{g.label} ({g.items.length})</h3>
                              <div className="divide-y divide-border">{g.items.map(videoRow)}</div>
                            </div>
                          ) : (
                            <details key={g.key}>
                              <summary className="min-h-11 cursor-pointer py-2 text-xs font-semibold uppercase tracking-wide text-muted">{g.label} ({g.items.length})</summary>
                              <div className="divide-y divide-border">{g.items.map(videoRow)}</div>
                            </details>
                          )
                        ) : null,
                      )}
                    </div>
                  ) : (
                    <p className="text-sm text-muted">Ningún vídeo todavía.</p>
                  )}
                </TabPanel>
              </div>
            </ClientTabs>
          </section>
          {canManage && !["finished", "cancelled"].includes(c.status) && (
            <Card title="En nombre de un creador">
              <OnBehalfForms campaignId={c.id} accepted={apps.filter((a) => a.status === "accepted").map((a) => ({ id: a.creator_id, name: cr(a.creator_id)?.display_name ?? "Creador" }))} formats={c.cpm_by_format != null ? campaignFormats(c) : []} platforms={c.platforms ?? ["tiktok"]} />
            </Card>
          )}
          <History type="campaign" id={c.id} />
        </div>

        <div className="min-w-0 space-y-4">
          {prizes && (
            <Card title="Bolsa de premios">
              {prizes === "error" ? <p className="text-sm text-muted">No se ha podido cargar la bolsa de premios.</p> : <PrizeBoard info={prizes} light audience="admin" />}
            </Card>
          )}
          {formatCpms && (
            <Card title="CPM por formato">
              <ul className="space-y-1 text-sm">
                {campaignFormats(c).map((f) => (
                  <li key={f} className="flex justify-between gap-3"><span>{FORMAT_INFO[f].label}</span><strong>{formatCpms[f] != null ? `${formatMoney(Math.round(formatCpms[f]! * 100))} por 1.000 views` : "—"}</strong></li>
                ))}
              </ul>
              <p className="mt-2 text-xs text-muted">Cada creador propone entre su precio a CPM − 0,20 y a CPM + 0,20 con su mediana de views (100.000 views a 0,70: de 50 a 90 €), nunca más que el máximo por vídeo ni lo libre ni menos que el mínimo de Parámetros. El artista no ve el CPM. Se cambia en «Datos de la campaña»: las propuestas pendientes que pasen del nuevo máximo bajan a él.</p>
            </Card>
          )}
          {c.cpm_eur != null && (
            <Card title="CPM de la campaña">
              <p className="text-sm">{formatMoney(Math.round(Number(c.cpm_eur) * 100))} por cada 1.000 views: cada creador cobra su mediana de views / 1.000 × CPM, con el redondeo y los mínimos y máximos de Parámetros. Sin contraofertas.</p>
            </Card>
          )}
          <Card title="Resultados">
            <CampaignPerformance videos={videos ?? []} names={Object.fromEntries([...creators.values()].map((x) => [x.user_id, x.display_name ?? "Creador"]))} light />
            {budget.bonus_reserved_cents || budget.bonus_charged_cents ? (
              <p className="mt-3 text-xs text-muted">Bonus: {formatMoney(budget.bonus_reserved_cents ?? 0)} reservados del presupuesto · {formatMoney(budget.bonus_charged_cents ?? 0)} ya cargados{budget.bonus_pool_cents != null ? ` · tope de bonus ${formatMoney(budget.bonus_pool_cents)}` : ""}.</p>
            ) : null}
          </Card>
          <details className="card [&[open]>summary]:mb-3">
            <summary className="cursor-pointer text-sm font-semibold">Cómo se reparte el dinero</summary>
            <ol className="list-decimal space-y-1.5 pl-5 text-sm">
              <li>La organización ingresa dinero. De cada ingreso se descuenta su <strong>% de servicio</strong> (se fija en su ficha) como movimiento aparte.</li>
              <li>Lo que queda es saldo para campañas. El <strong>presupuesto</strong> de cada campaña va íntegro a creadores{c.prize_pool_pct != null && Number(c.prize_pool_pct) > 0 ? <>: el <strong>{formatPct(Math.round(Number(c.prize_pool_pct) * (100 - svc)) / 100)} del total</strong> de la campaña (lo que paga la organización) se reserva para los premios del top 3 y el resto paga vídeos</> : null}.</li>
              <li>Cada vídeo aprobado descuenta del presupuesto <strong>exactamente el precio acordado</strong> con ese creador.</li>
              <li>Al creador le llega ese precio <strong>menos su comisión</strong> (10 % en Parámetros: propone 100 € → recibe 90 €), al cobrarse cada vídeo. Si retira antes del plazo, se le descuenta además el % de cobro anticipado.</li>
            </ol>
          </details>
          <Card title="Datos de la campaña">
            {!canManage && <p className="mb-3 text-sm text-muted">Solo puedes consultar los datos de la campaña.</p>}
            <EditCampaignForm campaign={c} orgs={orgOptions} orgLocked={orgLocked} usedCents={usedCents} budgetLocked={!canMoney} readOnly={!canManage} formatDefaults={defaultFormatCpms(pricing)} />
          </Card>
          {/* Borrar exige «Organizaciones y equipos» (deleteCampaign): sin él no se enseña un botón que falla. */}
          {hasPermission(s.profile, "org.delete") && (
            <Card title="Zona peligrosa">
              <DeleteCampaignButton id={c.id} name={c.name} />
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
