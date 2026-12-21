import Link from "next/link";
import type { ReactNode } from "react";
import { Card, PageTitle } from "@/components/app/ui";
import { InboxBlock } from "@/components/app/InboxBlock";
import { requireRole, VIEW_AS_PERMISSION } from "@/lib/auth";
import { hasPermission } from "@/lib/admin-permissions";
import { createAdminClient } from "@/lib/supabase/admin";
import { systemHealth } from "@/lib/health";
import { primaryAccount } from "@/lib/creators";
import { formatMoney, formatNumber } from "@/lib/pricing";
import { tierRangesText } from "@/lib/campaign-formats";
import { payoutBreakdown } from "@/lib/money";
import { DataError, must } from "@/lib/must";
import { creatorNames, getAdminCounts, inboxTotal } from "@/lib/admin-data";
import { isoDaysAgo, olderThanDays, waitingFor } from "@/lib/admin-labels";
import type { CreatorAccount } from "@/lib/database.types";
import { LinkStatusButtons, PrivateFileLink } from "./dinero/AdminMoneyForms";
import { QuickReview, RecheckHealthButton, ResolvePublicationNoteButton, ResolveReportButton, RetryEmailButton } from "./InboxActions";
import { reportReasonLabel } from "@/lib/reports";
import { ViewAsButton } from "@/components/app/ViewAsButton";
import { CampaignReviewInbox } from "./campanas/RevisionCampanas";
import { CronInbox } from "./CronInbox";
import { CRON_HEALTH_LABEL } from "@/lib/health-checks";
import { EventReviewInbox } from "./eventos/RevisionEventos";
import { eventsInReviewCount } from "@/lib/event-flow";

const LIMIT = 20;

/** Familias de la bandeja: los filtros de arriba (reunión del 07/11/2026, estilo Attio). */
type Kind = "dinero" | "creadores" | "campanas" | "denuncias" | "mensajes" | "sistema";
const KINDS: { k: Kind; label: string }[] = [
  { k: "dinero", label: "Dinero" },
  { k: "creadores", label: "Creadores" },
  { k: "campanas", label: "Campañas" },
  { k: "denuncias", label: "Denuncias" },
  { k: "mensajes", label: "Mensajes" },
  { k: "sistema", label: "Sistema" },
];
const isKind = (v: string | undefined): v is Kind => KINDS.some((x) => x.k === v);

/**
 * Bloque de la bandeja: cabecera fina con el total real (el mismo que el menú) y «ver los 50» (#263), y filas compactas.
 * Vacío o fuera del filtro elegido, no se pinta.
 */
function Section({ k, filter, title, total, shown, href, children }: { k: Kind; filter?: Kind; title: string; total: number; shown: number; href?: string; children: ReactNode }) {
  if (!total || (filter && filter !== k)) return null;
  return <InboxBlock title={title} total={total} shown={shown} href={href}>{children}</InboxBlock>;
}

export default async function AdminInbox({ searchParams }: { searchParams: Promise<{ tipo?: string }> }) {
  const s = await requireRole("admin");
  const tipoParam = (await searchParams).tipo;
  const tipo = isKind(tipoParam) ? tipoParam : undefined;
  const show = (k: Kind) => !tipo || tipo === k;
  const canManage = hasPermission(s.profile, "platform.manage");
  const admin = createAdminClient();
  // Todo lo que no depende de nada se pide a la vez: contadores, listas, indicadores y atajos «ver como».
  // Las dos listas que solo se piden si su contador es > 0 salen en cuanto llegan los contadores, sin esperar al resto.
  const countsP = getAdminCounts();
  const eventsInReviewP = eventsInReviewCount();
  const extrasP = countsP.then((c) =>
    Promise.all([
      c && c.bonus_unmeasured > 0 ? admin.rpc("admin_bonus_unmeasured", { p_limit: LIMIT }) : Promise.resolve({ data: [], error: null }),
      c && c.publications_unpaid > 0
        ? admin.from("campaign_videos").select("id, campaign_id, creator_id, price_cents, payment_pending_at").eq("status", "approved").is("earning_id", null).not("payment_pending_at", "is", null).order("payment_pending_at").limit(LIMIT)
        : Promise.resolve({ data: [], error: null }),
    ]),
  );
  // Atajos "ver como": un creador aprobado (o el último) y una persona de alguna organización.
  // (el orden del enum no pone «approved» delante: se pide primero un aprobado y, si no hay, el último que se dio de alta).
  // Denuncias abiertas (App Store 1.2): las más antiguas primero.
  const reportsP = Promise.all([
    admin.from("reports").select("id", { count: "exact", head: true }).is("handled_at", null),
    admin.from("reports").select("id, reporter_id, target_type, target_id, reason, details, created_at").is("handled_at", null).order("created_at").limit(LIMIT),
  ]);
  // Cuentas de artista que se han dado de alta solas y esperan a que Ritmya las acepte (reunión del 07/11/2026).
  const pendingOrgsP = admin.from("organizations").select("id, name, created_at", { count: "exact" }).eq("review_status", "pending").eq("status", "active").order("created_at").limit(LIMIT);
  const samplesP = Promise.all([
    admin.from("creators").select("user_id, display_name").eq("review_status", "approved").order("updated_at", { ascending: false }).limit(1).maybeSingle(),
    admin.from("creators").select("user_id, display_name").order("created_at", { ascending: false }).limit(1).maybeSingle(),
    admin.from("organization_members").select("user_id, full_name, org_id").eq("status", "active").not("user_id", "is", null).order("joined_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  const [counts, [bonusUnmeasuredRes, unpaidRes], [{ data: approvedCreator }, { data: latestCreator }, { data: sampleMember }], lists] = await Promise.all([countsP, extrasP, samplesP, Promise.all([
    systemHealth(),
    admin.from("creators").select("*").eq("review_status", "pending").order("updated_at", { ascending: true }).limit(LIMIT),
    admin.from("creator_accounts").select("*").eq("link_status", "pending").or("link_code.not.is.null,link_requested_at.not.is.null").order("link_requested_at", { ascending: true }).limit(LIMIT),
    admin.from("stats_uploads").select("id, creator_id, created_at, video_path").eq("status", "pending").order("created_at").limit(LIMIT),
    admin.from("payouts").select("*").in("status", ["requested", "invoice_received"]).order("requested_at").limit(LIMIT),
    admin.from("campaign_applications").select("id, campaign_id, creator_id, created_at").eq("status", "requested").order("created_at").limit(LIMIT),
    admin.from("contact_messages").select("id, name, kind, message, created_at").eq("handled", false).order("created_at", { ascending: false }).limit(5),
    admin.from("campaign_videos").select("id, campaign_id, creator_id, created_at, updated_at").eq("status", "submitted").order("updated_at").limit(LIMIT),
    admin.rpc("admin_overdue_applications", { p_limit: LIMIT }),
    admin.from("campaigns").select("id, name, org_id, updated_at").eq("status", "pending_approval").order("updated_at").limit(LIMIT),
    admin.from("org_invoices").select("id, org_id, number, amount_cents, issued_at").eq("status", "pending").lt("issued_at", isoDaysAgo(30).slice(0, 10)).order("issued_at").limit(LIMIT),
    admin.from("email_log").select("id, to_emails, subject, error, created_at, attempts").eq("status", "failed").gt("created_at", isoDaysAgo(7)).order("created_at", { ascending: false }).limit(LIMIT),
    admin.from("money_approvals").select("id, summary, created_at, requested_by").eq("status", "pending").order("created_at").limit(LIMIT),
    Promise.all([
      admin.from("creators").select("user_id", { count: "exact", head: true }),
      admin.from("creators").select("user_id", { count: "exact", head: true }).eq("review_status", "approved"),
      admin.from("organizations").select("id", { count: "exact", head: true }),
      admin.from("campaigns").select("id", { count: "exact", head: true }).in("status", ["approved", "active"]),
    ]),
    // Enlaces publicados que la verificación automática no pudo dar por buenos (o sin lector configurado para su red) (#291): el mismo
    // filtro que el contador (ya intentada o más de una hora esperando), así número y filas coinciden (#324).
    admin
      .from("campaign_videos")
      .select("id, campaign_id, creator_id, publication_submitted_at, verification_note")
      .eq("status", "approved")
      .eq("publication_status", "submitted")
      .or(`verification.not.is.null,publication_submitted_at.lt.${isoDaysAgo(1 / 24)}`)
      .order("publication_submitted_at")
      .limit(LIMIT),
  ])]);
  if (!counts) throw new DataError("contadores de la bandeja", "la función admin_counts ha fallado");
  const pendingOrgsRes = await pendingOrgsP;
  const pendingOrgs = must(pendingOrgsRes, "cuentas de artista por aceptar") ?? [];
  const pendingOrgsTotal = pendingOrgsRes.count ?? pendingOrgs.length;
  const [health, pendingCreatorsRes, linksRes, statsRes, payoutsRes, appsRes, messagesRes, videosRes, overdueRes, pendingCampaignsRes, invoicesRes, emailsRes, approvalsRes, kpis, publicationsRes] = lists;
  const pendingCreators = must(pendingCreatorsRes, "creadores pendientes") ?? [];
  const links = must(linksRes, "cuentas por verificar") ?? [];
  const stats = must(statsRes, "estadísticas pendientes") ?? [];
  const payouts = must(payoutsRes, "cobros") ?? [];
  const apps = must(appsRes, "propuestas") ?? [];
  const messages = must(messagesRes, "mensajes") ?? [];
  const videos = must(videosRes, "vídeos en revisión") ?? [];
  const overdue = must(overdueRes, "plazos vencidos") ?? [];
  const pendingCampaigns = must(pendingCampaignsRes, "campañas por aprobar") ?? [];
  const invoices = must(invoicesRes, "facturas pendientes") ?? [];
  const emails = must(emailsRes, "correos fallidos") ?? [];
  const approvals = must(approvalsRes, "aprobaciones") ?? [];
  const publications = must(publicationsRes, "publicaciones por verificar") ?? [];
  // Bonus en juego sin views medidas (la misma función SQL que el contador admin_counts.bonus_unmeasured, ya filtrada
  // y con LIMIT filas) y publicaciones verificadas cuyo pago espera saldo de la organización (abono al publicar).
  const unmeasured = must(bonusUnmeasuredRes, "bonus sin views medidas") ?? [];
  const unpaid = must(unpaidRes, "publicaciones sin saldo para pagar") ?? [];
  const kpiCounts = kpis.map((k, i) => must({ data: k.count, error: k.error }, `indicador ${i + 1}`));
  // Publicaciones que el artista aprobó y la comprobación automática vio raras (AD4, 06/12/2026): quedan verificadas y
  // aquí se ven las dudas, hasta que alguien las marca como revisadas.
  const pubNotesRes = await admin.from("publication_admin_notes").select("id, video_id, note, created_at, campaign_videos(campaign_id, creator_id)", { count: "exact" }).is("resolved_at", null).order("created_at").limit(LIMIT);
  const pubNotes = (must(pubNotesRes, "notas internas de publicaciones") ?? []).map((n) => ({ ...n, campaign_id: n.campaign_videos?.campaign_id ?? "", creator_id: n.campaign_videos?.creator_id ?? "" }));
  const pubNotesTotal = pubNotesRes.count ?? pubNotes.length;

  const sampleCreator = approvedCreator ?? latestCreator;
  const creatorIds = [...pendingCreators.map((c) => c.user_id), ...links.map((l) => l.creator_id), ...stats.map((x) => x.creator_id), ...payouts.map((p) => p.creator_id), ...apps.map((a) => a.creator_id), ...videos.map((v) => v.creator_id), ...overdue.map((o) => o.creator_id), ...publications.map((v) => v.creator_id), ...unmeasured.map((v) => v.creator_id), ...unpaid.map((v) => v.creator_id), ...pubNotes.map((n) => n.creator_id).filter(Boolean)];
  const campaignIds = [...new Set([...apps.map((a) => a.campaign_id), ...videos.map((v) => v.campaign_id), ...overdue.map((o) => o.campaign_id), ...publications.map((v) => v.campaign_id), ...unmeasured.map((v) => v.campaign_id), ...unpaid.map((v) => v.campaign_id), ...pubNotes.map((n) => n.campaign_id).filter(Boolean)])];
  const orgIds = [...new Set([...pendingCampaigns.map((c) => c.org_id), ...invoices.map((i) => i.org_id), ...(sampleMember ? [sampleMember.org_id] : [])])];
  const [names, accountsRes, campaignsRes, orgsRes] = await Promise.all([
    creatorNames(creatorIds),
    pendingCreators.length ? admin.from("creator_accounts").select("*").in("creator_id", pendingCreators.map((c) => c.user_id)) : Promise.resolve({ data: [] as CreatorAccount[], error: null }),
    campaignIds.length ? admin.from("campaigns").select("id, name, selection_mode, review_mode").in("id", campaignIds) : Promise.resolve({ data: [] as { id: string; name: string; selection_mode: string; review_mode: string }[], error: null }),
    orgIds.length ? admin.from("organizations").select("id, name").in("id", orgIds) : Promise.resolve({ data: [] as { id: string; name: string }[], error: null }),
  ]);
  const accByCreator = new Map<string, CreatorAccount[]>();
  for (const a of must(accountsRes, "cuentas") ?? []) accByCreator.set(a.creator_id, [...(accByCreator.get(a.creator_id) ?? []), a]);
  const campaignRows = must(campaignsRes, "campañas") ?? [];
  const campaignName = new Map(campaignRows.map((c) => [c.id, c.name]));
  // Campañas con «Elegid los creadores por mí» o «Gestionad las aprobaciones»: decide Ritmya (la organización no puede).
  const ritmyaSelects = new Set(campaignRows.filter((c) => c.selection_mode === "ritmya").map((c) => c.id));
  const ritmyaReviews = new Set(campaignRows.filter((c) => c.review_mode === "ritmya").map((c) => c.id));
  const orgName = new Map((must(orgsRes, "organizaciones") ?? []).map((o) => [o.id, o.name]));
  const name = (id: string) => names.get(id) || id.slice(0, 8);
  const healthOk = health.every((h) => h.ok);
  const healthIssues = health.filter((h) => !h.ok).length;
  const eventsInReview = await eventsInReviewP;
  const [reportsCountRes, reportsRes] = await reportsP;
  const reportsTotal = reportsCountRes.count ?? 0;
  const reports = must(reportsRes, "denuncias") ?? [];
  const [reportCampaigns, reportCreators] = await Promise.all([
    reports.some((r) => r.target_type === "campaign") ? admin.from("campaigns").select("id, name").in("id", reports.filter((r) => r.target_type === "campaign").map((r) => r.target_id)) : Promise.resolve({ data: [] as { id: string; name: string }[] }),
    creatorNames([...reports.filter((r) => r.target_type === "creator").map((r) => r.target_id), ...reports.map((r) => r.reporter_id ?? "")]),
  ]);
  const reportCampaignName = new Map((reportCampaigns.data ?? []).map((c) => [c.id, c.name]));
  // Las cuentas de artista por aceptar salen en la bandeja (bajo Campañas), así que cuentan en el total y en su filtro.
  const total = inboxTotal(counts, eventsInReview) + reportsTotal + pendingOrgsTotal;
  const byKind: Record<Kind, number> = {
    dinero: counts.approvals + (counts.payment_incidents ?? 0) + counts.payouts_open + counts.invoices_overdue,
    creadores: counts.pending_creators + counts.links + counts.stats_pending,
    campanas: pendingOrgsTotal + eventsInReview + counts.campaigns_review + counts.change_requests + (counts.budget_requests ?? 0) + counts.videos_submitted + counts.publications_review + (counts.bonus_unmeasured ?? 0) + counts.overdue + counts.campaigns_pending + counts.applications,
    denuncias: reportsTotal,
    mensajes: counts.messages,
    sistema: counts.emails_failed,
  };
  // El titular cuenta también los avisos de configuración: «Todo al día» con avisos debajo se contradecía (#433).
  const decisions = total ? `${total} cosa${total > 1 ? "s" : ""} esperando tu decisión` : "Nada por decidir";
  const intro = healthIssues ? `${decisions} · ${healthIssues} aviso${healthIssues > 1 ? "s" : ""} de configuración.` : total ? `${decisions}.` : "Nada pendiente. Todo al día.";

  return (
    <>
      <PageTitle title="Bandeja" intro={intro} />
      <nav aria-label="Filtrar la bandeja" className="mb-4 flex flex-wrap gap-1.5">
        <Link href="/app/admin" aria-current={!tipo ? "page" : undefined} className={`rounded-md border px-2.5 py-1 text-xs font-medium transition ${!tipo ? "border-foreground bg-foreground text-white" : "border-border bg-surface text-muted hover:text-foreground"}`}>
          Todo <span className="tabular-nums opacity-70">{total}</span>
        </Link>
        {KINDS.map(({ k, label }) => (
          <Link key={k} href={`/app/admin?tipo=${k}`} scroll={false} aria-current={tipo === k ? "page" : undefined} className={`rounded-md border px-2.5 py-1 text-xs font-medium transition ${tipo === k ? "border-foreground bg-foreground text-white" : "border-border bg-surface text-muted hover:text-foreground"}`}>
            {label} <span className="tabular-nums opacity-70">{byKind[k]}</span>
          </Link>
        ))}
      </nav>
      {tipo && !byKind[tipo] && <p className="mb-4 rounded-[var(--radius-card)] border border-border bg-surface px-4 py-6 text-center text-[13px] text-muted">Nada pendiente aquí.</p>}
      {/* Campañas propuestas o editadas por las organizaciones, cambios y ampliaciones de bolsa (#144, #48). */}
      {show("campanas") && <CampaignReviewInbox />}
      {/* Eventos enviados por las organizaciones (#422). */}
      {show("campanas") && <EventReviewInbox />}

      {!healthOk && show("sistema") && (
        <div className="mb-6 rounded-[var(--radius-card)] border border-warn/40 bg-warn/5 p-4 text-sm" role="status">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-semibold">Configuración pendiente</p>
            <RecheckHealthButton />
          </div>
          <ul className="mt-1 space-y-1">
            {health.filter((h) => !h.ok).map((h) => (
              // Las tareas programadas tienen su propia tarjeta debajo con el detalle de cada una: aquí no se repiten (#433).
              <li key={h.label}><strong>{h.label}:</strong> <span className="text-muted">{h.label === CRON_HEALTH_LABEL && !h.detail.startsWith("No se pudo") ? "el detalle de cada una está en «Tareas programadas con problemas», justo debajo." : h.detail}</span></li>
            ))}
          </ul>
        </div>
      )}

      <div className="space-y-3">
        {/* Tareas programadas que fallan o no se ejecutan (#313). */}
        {show("sistema") && <CronInbox />}
        {counts.approvals > 0 && (
          <Section k="dinero" filter={tipo} title="Aprobaciones de dinero" total={counts.approvals} shown={approvals.length} href="/app/admin/dinero">
            <ul className="divide-y divide-border">
              {approvals.map((a) => (
                <li key={a.id} className="flex flex-wrap items-center gap-2 py-2">
                  <span className="flex-1">{a.summary} <span className="text-xs text-muted">· {waitingFor(a.created_at)}{a.requested_by === s.userId ? " · la pediste tú" : ""}</span></span>
                  <Link href="/app/admin/dinero" className="btn-secondary text-xs">Decidir</Link>
                </li>
              ))}
            </ul>
          </Section>
        )}

        {(counts.payment_incidents ?? 0) > 0 && (
          <Section k="dinero" filter={tipo} title="Incidencias de la pasarela sin resolver" total={counts.payment_incidents} shown={counts.payment_incidents}>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <p className="flex-1 text-muted">Pagos cobrados sin abonar, devoluciones o contracargos. El saldo de la organización no se cambia solo: revisa cada una y márcala como resuelta.</p>
              <Link href="/app/admin/dinero" className="btn-secondary text-xs">Revisar</Link>
            </div>
          </Section>
        )}

        {counts.emails_failed > 0 && (
          <Section k="sistema" filter={tipo} title="Correos que no han llegado (últimos 7 días)" total={counts.emails_failed} shown={emails.length} href="/app/admin/correos">
            <ul className="divide-y divide-border">
              {emails.map((m) => (
                <li key={m.id} className="flex flex-wrap items-center gap-2 py-2">
                  <span className="min-w-0 flex-1">
                    <span className="font-medium">{m.subject}</span> <span className="text-muted">→ {m.to_emails.join(", ")}</span>
                    <span className="block text-xs text-danger">{m.error}{m.attempts > 1 ? ` · ${m.attempts} intentos` : ""} · {waitingFor(m.created_at)}</span>
                  </span>
                  {canManage && <RetryEmailButton id={m.id} />}
                </li>
              ))}
            </ul>
          </Section>
        )}

        <Section k="campanas" filter={tipo} title="Cuentas de artista por aceptar" total={pendingOrgsTotal} shown={pendingOrgs.length} href="/app/admin/artistas">
          <ul className="divide-y divide-border">
            {pendingOrgs.map((o) => (
              <li key={o.id} className="flex flex-wrap items-center gap-2 py-2">
                <span className="flex-1"><Link href={`/app/admin/artistas/${o.id}`} className="font-medium hover:underline">{o.name}</Link> <span className="text-xs text-muted">· se dio de alta {waitingFor(o.created_at)}</span></span>
                <Link href={`/app/admin/artistas/${o.id}`} className="btn-secondary text-xs">Revisar</Link>
              </li>
            ))}
          </ul>
        </Section>

        <Section k="creadores" filter={tipo} title="Creadores por aprobar" total={counts.pending_creators} shown={pendingCreators.length} href="/app/admin/creadores?estado=pending">
          <ul className="divide-y divide-border">
              {pendingCreators.map((c) => {
                const main = primaryAccount(accByCreator.get(c.user_id) ?? []);
                return (
                  <li key={c.user_id} className="grid grid-cols-1 gap-3 py-2.5 md:grid-cols-[minmax(0,1fr)_auto]">
                    <div className="min-w-0 text-sm">
                      <Link href={`/app/admin/creadores/${c.user_id}`} className="font-medium hover:underline">{c.display_name || "(sin nombre)"}</Link>
                      <span className="text-xs text-muted"> · {waitingFor(c.updated_at)}</span>
                      <p className="text-xs text-muted">
                        {main ? <a href={main.url ?? "#"} target="_blank" rel="noreferrer" className="hover:underline">{main.platform} @{main.handle}</a> : "sin cuenta"} · {formatNumber(main?.median_views_30d)} views por vídeo (mediana) · cobra {tierRangesText(main?.median_views_30d) ?? "sin rango"} · {c.niches.join(", ") || "sin nicho"} · audiencia {c.audience_country}
                      </p>
                    </div>
                    {canManage && <QuickReview creatorId={c.user_id} name={c.display_name || "el creador"} />}
                  </li>
                );
              })}
          </ul>
        </Section>

        {counts.links > 0 && (
          <Section k="creadores" filter={tipo} title="Cuentas por verificar" total={counts.links} shown={links.length} href="/app/admin/creadores?pendiente=vinculaciones">
            <ul className="divide-y divide-border">
              {links.map((a) => (
                <li key={a.id} className="flex flex-wrap items-center gap-2 py-2.5 text-sm">
                  <div className="min-w-0 flex-1">
                    <Link href={`/app/admin/creadores/${a.creator_id}`} className="font-medium hover:underline">{name(a.creator_id)}</Link>
                    <p className="text-xs text-muted">{a.platform} @{a.handle} · {a.link_code ? <>código <code className="font-mono">{a.link_code}</code></> : "cambio de cuenta de un creador aprobado"} · {waitingFor(a.link_requested_at)}{a.url && <> · <a href={a.url} target="_blank" rel="noreferrer" className="text-brand hover:underline">{a.link_code ? "comprobar bio" : "abrir perfil"}</a></>}</p>
                  </div>
                  {canManage && <LinkStatusButtons accountId={a.id} status={a.link_status} handle={a.handle} />}
                </li>
              ))}
            </ul>
          </Section>
        )}

        {counts.videos_submitted > 0 && (
          <Section k="campanas" filter={tipo} title="Vídeos de campaña en revisión" total={counts.videos_submitted} shown={videos.length} href="/app/admin/campanas?pendiente=videos">
            <p className="mb-2 text-xs text-muted">Los revisa la organización; si tardan, puedes aprobarlos o pedir cambios tú desde la campaña. Los marcados «aprueba Ritmya» solo los puedes decidir tú.</p>
            <ul className="divide-y divide-border">
              {videos.map((v) => (
                <li key={v.id} className="flex flex-wrap items-center gap-2 py-2">
                  <span className="min-w-0 flex-1 [overflow-wrap:anywhere]"><Link href={`/app/admin/creadores/${v.creator_id}`} className="font-medium hover:underline">{name(v.creator_id)}</Link> → {campaignName.get(v.campaign_id) ?? "campaña"} {ritmyaReviews.has(v.campaign_id) && <span className="badge bg-foreground/[0.07] text-muted">aprueba Ritmya</span>} <span className="text-xs text-muted">· subido {waitingFor(v.updated_at)}</span></span>
                  <Link href={`/app/admin/campanas/${v.campaign_id}`} className="btn-secondary text-xs">Revisar</Link>
                </li>
              ))}
            </ul>
          </Section>
        )}

        {counts.publications_review > 0 && (
          <Section k="campanas" filter={tipo} title="Publicaciones por verificar a mano" total={counts.publications_review} shown={publications.length} href="/app/admin/campanas?pendiente=publicaciones">
            <p className="mb-2 text-xs text-muted">La comprobación automática no pudo confirmar el enlace (o no hay lectura automática para esa red). Revísalo en la campaña: verificado paga si el abono es al publicar.</p>
            <ul className="divide-y divide-border">
              {publications.map((v) => (
                <li key={v.id} className="flex flex-wrap items-center gap-2 py-2">
                  <span className="flex-1"><Link href={`/app/admin/creadores/${v.creator_id}`} className="font-medium hover:underline">{name(v.creator_id)}</Link> → {campaignName.get(v.campaign_id) ?? "campaña"} <span className="text-xs text-muted">· enlace pegado {v.publication_submitted_at ? waitingFor(v.publication_submitted_at) : ""}{v.verification_note ? ` · ${v.verification_note}` : ""}</span></span>
                  <Link href={`/app/admin/campanas/${v.campaign_id}`} className="btn-secondary text-xs">Verificar</Link>
                </li>
              ))}
            </ul>
          </Section>
        )}

        {pubNotesTotal > 0 && (
          <Section k="campanas" filter={tipo} title="Publicaciones aprobadas con dudas" total={pubNotesTotal} shown={pubNotes.length}>
            <p className="mb-2 text-xs text-muted">El artista las aprobó y quedan verificadas (lo que aprueba el artista es definitivo), pero la comprobación automática vio algo raro. Nota interna: el creador y el artista no la ven.</p>
            <ul className="divide-y divide-border">
              {pubNotes.map((n) => (
                <li key={n.id} className="flex flex-wrap items-center gap-2 py-2">
                  <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{n.creator_id ? <Link href={`/app/admin/creadores/${n.creator_id}`} className="font-medium hover:underline">{name(n.creator_id)}</Link> : "Creador"} → {campaignName.get(n.campaign_id) ?? "campaña"} <span className="text-xs text-muted">· {waitingFor(n.created_at)} · {n.note}</span></span>
                  {n.campaign_id && <Link href={`/app/admin/campanas/${n.campaign_id}`} className="btn-secondary text-xs">Ver la campaña</Link>}
                  <ResolvePublicationNoteButton id={n.id} />
                </li>
              ))}
            </ul>
          </Section>
        )}

        {counts.bonus_unmeasured > 0 && (
          <Section k="campanas" filter={tipo} title="Vídeos con bonus en juego sin views medidas" total={counts.bonus_unmeasured} shown={unmeasured.length} href="/app/admin/campanas?pendiente=bonus">
            <p className="mb-2 text-xs text-muted">Están cerca de su día del bonus (o ya lo han pasado) y no tenemos views recientes. Sin medición el bonus no se decide: anota las views en la campaña («Anotar views») o márcalo como retirado.</p>
            <ul className="divide-y divide-border">
              {unmeasured.map((v) => (
                <li key={v.id} className="flex flex-wrap items-center gap-2 py-2">
                  <span className="flex-1"><Link href={`/app/admin/creadores/${v.creator_id}`} className="font-medium hover:underline">{name(v.creator_id)}</Link> → {campaignName.get(v.campaign_id) ?? "campaña"} <span className="text-xs text-muted">· bonus {formatMoney(v.bonus_reserved_cents)} · {v.views_measured_at ? `medido ${waitingFor(v.views_measured_at)}` : "nunca medido"}</span></span>
                  <Link href={`/app/admin/campanas/${v.campaign_id}`} className="btn-secondary text-xs">Anotar views</Link>
                </li>
              ))}
            </ul>
          </Section>
        )}

        {counts.publications_unpaid > 0 && (
          <Section k="dinero" filter={tipo} title="Publicaciones verificadas sin saldo para pagar" total={counts.publications_unpaid} shown={unpaid.length} href="/app/admin/campanas?pendiente=sin-saldo">
            <p className="mb-2 text-xs text-muted">La organización no tenía saldo al verificar la publicación: el pago al creador se hace solo en cuanto lo tenga (se reintenta a diario).</p>
            <ul className="divide-y divide-border">
              {unpaid.map((v) => (
                <li key={v.id} className="flex flex-wrap items-center gap-2 py-2">
                  <span className="flex-1"><Link href={`/app/admin/creadores/${v.creator_id}`} className="font-medium hover:underline">{name(v.creator_id)}</Link> → {campaignName.get(v.campaign_id) ?? "campaña"} <span className="text-xs text-danger">· {formatMoney(v.price_cents)} pendientes {v.payment_pending_at ? waitingFor(v.payment_pending_at) : ""}</span></span>
                  <Link href={`/app/admin/campanas/${v.campaign_id}`} className="btn-secondary text-xs">Ver campaña</Link>
                </li>
              ))}
            </ul>
          </Section>
        )}

        {counts.overdue > 0 && (
          <Section k="campanas" filter={tipo} title="Plazos vencidos (vídeo sin entregar)" total={counts.overdue} shown={overdue.length} href="/app/admin/campanas?pendiente=plazos">
            <ul className="divide-y divide-border">
              {overdue.map((o) => (
                <li key={o.id} className="flex flex-wrap items-center gap-2 py-2">
                  <span className="flex-1"><Link href={`/app/admin/creadores/${o.creator_id}`} className="font-medium hover:underline">{name(o.creator_id)}</Link> → {campaignName.get(o.campaign_id) ?? "campaña"} <span className="text-xs text-danger">· venció {waitingFor(o.deadline_at)}</span></span>
                  <Link href={`/app/admin/campanas/${o.campaign_id}`} className="btn-secondary text-xs">Ver campaña</Link>
                </li>
              ))}
            </ul>
          </Section>
        )}

        {counts.campaigns_pending > 0 && (
          <Section k="campanas" filter={tipo} title="Campañas esperando a que la organización las apruebe" total={counts.campaigns_pending} shown={pendingCampaigns.length} href="/app/admin/campanas?estado=pending_approval">
            <ul className="divide-y divide-border">
              {pendingCampaigns.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center gap-2 py-2">
                  <span className="flex-1"><Link href={`/app/admin/campanas/${c.id}`} className="font-medium hover:underline">{c.name}</Link> · {orgName.get(c.org_id) ?? "organización"} <span className="text-xs text-muted">· {waitingFor(c.updated_at)}</span></span>
                </li>
              ))}
            </ul>
          </Section>
        )}

        {counts.applications > 0 && (
          <Section k="campanas" filter={tipo} title="Creadores que piden entrar en campañas" total={counts.applications} shown={apps.length} href="/app/admin/campanas?pendiente=propuestas">
            {apps.some((a) => ritmyaSelects.has(a.campaign_id)) && <p className="mb-2 text-xs text-muted">Las marcadas «elige Ritmya» solo las puedes decidir tú: la organización contrató que elijamos los creadores.</p>}
            <ul className="divide-y divide-border">
              {apps.map((a) => (
                <li key={a.id} className="flex flex-wrap items-center gap-2 py-2">
                  <span className="flex-1"><Link href={`/app/admin/creadores/${a.creator_id}`} className="font-medium hover:underline">{name(a.creator_id)}</Link> → {campaignName.get(a.campaign_id) ?? "campaña"} {ritmyaSelects.has(a.campaign_id) && <span className="badge bg-foreground/[0.07] text-muted">elige Ritmya</span>} <span className="text-xs text-muted">· {waitingFor(a.created_at)}</span></span>
                  <Link href={`/app/admin/campanas/${a.campaign_id}`} className="btn-secondary text-xs">Decidir</Link>
                </li>
              ))}
            </ul>
          </Section>
        )}

        {counts.payouts_open > 0 && (
          <Section k="dinero" filter={tipo} title="Cobros en curso" total={counts.payouts_open} shown={payouts.length} href="/app/admin/dinero">
            {counts.payouts_stuck > 0 && <p className="mb-2 text-xs font-semibold text-danger">{counts.payouts_stuck} con la factura recibida hace más de 7 días sin pagar.</p>}
            <ul className="divide-y divide-border">
              {payouts.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center gap-2 py-2">
                  <span className="flex-1"><Link href={`/app/admin/creadores/${p.creator_id}`} className="font-medium hover:underline">{name(p.creator_id)}</Link> · pagar {formatMoney(payoutBreakdown(p).net_cents)}{p.fee_cents ? ` (${formatMoney(p.amount_cents)} bruto)` : ""} · {p.invoice_path ? <><PrivateFileLink path={p.invoice_path} label="factura recibida" /> <span className={`text-xs ${olderThanDays(p.invoice_received_at ?? p.updated_at, 7) ? "text-danger" : "text-muted"}`}>{waitingFor(p.invoice_received_at ?? p.updated_at)}</span></> : <>esperando factura <span className="text-xs text-muted">{waitingFor(p.requested_at)}</span></>}</span>
                  <Link href={`/app/admin/dinero?creador=${p.creator_id}`} className="btn-secondary text-xs">Gestionar</Link>
                </li>
              ))}
            </ul>
          </Section>
        )}

        {counts.invoices_overdue > 0 && (
          <Section k="dinero" filter={tipo} title="Facturas a organizaciones sin cobrar (más de 30 días)" total={counts.invoices_overdue} shown={invoices.length} href="/app/admin/dinero/facturas?estado=vencidas">
            <ul className="divide-y divide-border">
              {invoices.map((i) => (
                <li key={i.id} className="flex flex-wrap items-center gap-2 py-2">
                  <span className="flex-1"><Link href={`/app/admin/artistas/${i.org_id}`} className="font-medium hover:underline">{orgName.get(i.org_id) ?? "organización"}</Link> · factura {i.number} · {formatMoney(i.amount_cents)} <span className="text-xs text-danger">· emitida {waitingFor(i.issued_at)}</span></span>
                </li>
              ))}
            </ul>
          </Section>
        )}

        {counts.stats_pending > 0 && (
          <Section k="creadores" filter={tipo} title="Grabaciones de estadísticas por revisar" total={counts.stats_pending} shown={stats.length} href="/app/admin/estadisticas">
            <ul className="divide-y divide-border">
              {stats.map((u) => (
                <li key={u.id} className="flex flex-wrap items-center gap-2 py-2">
                  <span className="flex-1"><Link href={`/app/admin/creadores/${u.creator_id}`} className="font-medium hover:underline">{name(u.creator_id)}</Link> · {waitingFor(u.created_at)} · <PrivateFileLink path={u.video_path} label="▶ ver" /></span>
                  <Link href={`/app/admin/estadisticas?estado=all&id=${u.id}`} className="btn-secondary text-xs">Revisar</Link>
                </li>
              ))}
            </ul>
          </Section>
        )}

        <Section k="denuncias" filter={tipo} title="Denuncias" total={reportsTotal} shown={reports.length}>
          <p className="text-xs text-muted">Revisa el contenido y, si hace falta, suspende al creador o pausa la campaña desde su ficha. Cierra la denuncia con lo que hayas hecho.</p>
          <ul className="divide-y divide-border">
            {reports.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-2 py-2">
                <span className="min-w-0 flex-1">
                  {r.target_type === "campaign" ? (
                    <>Campaña <Link href={`/app/admin/campanas/${r.target_id}`} className="font-medium hover:underline">{reportCampaignName.get(r.target_id) ?? "campaña"}</Link></>
                  ) : (
                    <>Creador <Link href={`/app/admin/creadores/${r.target_id}`} className="font-medium hover:underline">{reportCreators.get(r.target_id) || "creador"}</Link></>
                  )}{" "}
                  <span className="badge bg-danger/15 text-danger">{reportReasonLabel(r.reason)}</span>{" "}
                  <span className="text-xs text-muted">· {waitingFor(r.created_at)}</span>
                  {r.details && <span className="block text-xs text-muted">«{r.details}»</span>}
                </span>
                {canManage && <ResolveReportButton id={r.id} />}
              </li>
            ))}
          </ul>
        </Section>

        {counts.messages > 0 && (
          <Section k="mensajes" filter={tipo} title="Mensajes sin atender" total={counts.messages} shown={messages.length} href="/app/admin/mensajes">
            <ul className="divide-y divide-border">
              {messages.map((m) => (
                <li key={m.id} className="py-2">
                  <p className="font-medium">{m.name} <span className="text-muted">· {m.kind} · {waitingFor(m.created_at)}</span></p>
                  <p className="line-clamp-2 text-xs text-muted">{m.message}</p>
                </li>
              ))}
            </ul>
          </Section>
        )}

        {!total && !tipo && <p className="rounded-[var(--radius-card)] border border-border bg-surface px-4 py-8 text-center text-[13px] text-muted">Nada pendiente. Todo al día.</p>}
        {!tipo && (
          <p className="pt-3 text-xs text-muted" title="Los registrados incluyen las cuentas dadas de baja.">
            <span className="tabular-nums text-foreground">{kpiCounts[0] ?? 0}</span> creadores registrados · <span className="tabular-nums text-foreground">{kpiCounts[1] ?? 0}</span> aprobados · <span className="tabular-nums text-foreground">{kpiCounts[2] ?? 0}</span> artistas y sellos · <span className="tabular-nums text-foreground">{kpiCounts[3] ?? 0}</span> campañas abiertas
          </p>
        )}
        {/* Sin el permiso de «ver como» los botones no aparecerían: la tarjeta entera sobra. */}
        {!tipo && hasPermission(s.profile, VIEW_AS_PERMISSION) && (
        <Card title="Ver la plataforma como la ven ellos">
          <p className="mb-3 text-sm text-muted">Abre el panel de un creador o de una organización tal y como lo ven ellos, sin poder tocar nada. Para salir, usa la barra naranja de arriba.</p>
          <div className="flex flex-wrap gap-2">
            {sampleCreator ? <ViewAsButton userId={sampleCreator.user_id} label={`Como creador (${sampleCreator.display_name ?? "creador"})`} className="btn-secondary text-xs" /> : <span className="text-xs text-muted">Aún no hay creadores.</span>}
            {sampleMember?.user_id ? <ViewAsButton userId={sampleMember.user_id} label={`Como artista/sello (${orgName.get(sampleMember.org_id) ?? sampleMember.full_name ?? "equipo"})`} className="btn-secondary text-xs" /> : <span className="text-xs text-muted">Aún no hay organizaciones con equipo: créala en Artistas y sellos.</span>}
          </div>
          <p className="help">También puedes entrar desde cualquier creador (Creadores → Ver panel) o desde cada persona del equipo de una organización.</p>
        </Card>
        )}
        {!tipo && <div className="flex flex-wrap gap-2">
          {canManage && <Link href="/app/admin/artistas/nueva" className="btn-primary text-xs">+ Nueva organización</Link>}
          {canManage && <Link href="/app/admin/campanas/nueva" className="btn-secondary text-xs">+ Nueva campaña</Link>}
          {canManage && <Link href="/app/admin/creadores/nuevo" className="btn-secondary text-xs">+ Creador a mano</Link>}
          {healthOk && <span className="ml-auto flex items-center gap-2 self-center text-xs text-ok">Sistema configurado ✓ <RecheckHealthButton /></span>}
        </div>}
      </div>
    </>
  );
}
