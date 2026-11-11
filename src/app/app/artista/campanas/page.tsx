import Link from "next/link";
import { CampaignServiceBadges, CampaignTypeBadge } from "@/components/app/campaign/CampaignTypeBadge";
import { Banner, EmptyState, Panel, SectionTitle } from "@/components/app/creator/ui";
import { BudgetBar, CampaignCover } from "@/components/app/creator/CampaignCover";
import { Icon } from "@/components/app/icons";
import { requireRole } from "@/lib/auth";
import { getMyOrg, getOrgCampaignList } from "@/lib/orgs";
import { CAMPAIGN_STATUS, OPEN_CAMPAIGN_STATES } from "@/lib/org-types";
import { formatMoney, formatNumber } from "@/lib/pricing";
import { toOrgGross } from "@/lib/economics";
import { formatDateEs } from "@/lib/dates";
import { createAdminClient } from "@/lib/supabase/admin";
import { must } from "@/lib/must";
import type { CampaignBudget } from "@/lib/database.types";

export default async function ArtistCampaigns({ searchParams }: { searchParams: Promise<{ f?: string }> }) {
  const s = await requireRole("artist");
  const { f = "all" } = await searchParams;
  const bundle = await getMyOrg(s);
  // La lista y los contadores de cada campaña (propuestas, vídeos, views, publicaciones por revisar y bolsa) a la vez:
  // una sola función SQL (org_campaign_counts) en lugar de descargar todas las filas para contarlas. La bolsa es la de
  // campaign_budget: «quedan» es lo mismo que «Libre» en la ficha, con lo comprometido descontado (vídeos en
  // revisión, aprobados sin pagar y bonus reservados), no solo lo gastado. Solo service_role: getMyOrg ya comprobó
  // que la persona es miembro de la organización.
  const [campaigns, countRows] = await Promise.all([
    bundle ? getOrgCampaignList(bundle.org.id) : [],
    bundle ? createAdminClient().rpc("org_campaign_counts", { p_org: bundle.org.id }).then((r) => must(r, "contadores de las campañas") ?? []) : [],
  ]);
  const countsBy = new Map(countRows.map((r) => [r.campaign_id, r]));
  const ZERO = { requested: 0, countered: 0, accepted: 0, submitted: 0, changes_requested: 0, approved: 0, views: 0, publications_review: 0, budget: null };
  const countsOf = (id: string) => countsBy.get(id) ?? ZERO;
  const budgetOf = (id: string) => (countsBy.get(id)?.budget ?? undefined) as unknown as CampaignBudget | undefined;
  const toReview = campaigns
    .map((c) => {
      const k = countsOf(c.id);
      // Publicaciones que la verificación automática dejó para revisión manual (#326): mismo criterio que el badge
      // del menú (orgPendingCounts) y el filtro «Publicación por revisar» de la campaña.
      return { c, proposals: k.requested, vids: k.submitted, pubsToReview: k.publications_review, approval: c.status === "pending_approval", countered: k.countered, changes: k.changes_requested, waiting: k.countered + k.changes_requested };
    })
    .filter((x) => x.proposals || x.vids || x.pubsToReview || x.approval || x.waiting);
  const open = (st: string) => (OPEN_CAMPAIGN_STATES as string[]).includes(st);
  const filtered = f === "active" ? campaigns.filter((c) => open(c.status)) : f === "closed" ? campaigns.filter((c) => !open(c.status)) : campaigns;
  const totalVideos = campaigns.reduce((a, c) => a + countsOf(c.id).approved, 0);
  const totalViews = campaigns.reduce((a, c) => a + Number(countsOf(c.id).views ?? 0), 0);
  const pendingTotal = toReview.reduce((a, x) => a + x.proposals + x.vids + x.pubsToReview + (x.approval ? 1 : 0), 0);
  // Enlace de cada fila: a lo primero que toca revisar; si solo hay cosas esperando al creador, a donde están (vídeos
  // con cambios pedidos: filtro «cambios» de la pestaña Vídeos; contraofertas: Propuestas).
  const reviewHref = (x: (typeof toReview)[number]) =>
    `/app/artista/campanas/${x.c.id}${x.proposals ? "?t=propuestas" : x.vids ? "?t=videos" : x.pubsToReview ? "?t=videos&estado=publicacion" : !x.approval && !x.countered && x.changes ? "?t=videos&estado=cambios" : "?t=propuestas"}`;

  return (
    <>
      <Banner icon="campaigns" title="Tus" highlight="campañas" subtitle="Pagas solo por vídeos aprobados. Cada campaña tiene su bolsa y su equipo de creadores." action={bundle ? <Link href="/app/artista/campanas/nueva" className="btn-primary min-h-11">Nueva campaña</Link> : undefined} />

      {toReview.length > 0 && (
        <Panel className="mb-6">
          <SectionTitle icon="bell" aside={pendingTotal ? `${pendingTotal} pendientes` : undefined}>Te toca revisar</SectionTitle>
          <ul className="divide-y divide-white/10">
            {toReview.map((x) => {
              const { c, proposals, vids, pubsToReview, approval, waiting } = x;
              const mine = proposals + vids + pubsToReview + (approval ? 1 : 0);
              return (
              <li key={c.id}>
                <Link href={reviewHref(x)} className="group flex min-h-11 items-center gap-3 py-3">
                  <CampaignCover image={c.cover_url} video={null} className="h-12 w-12 shrink-0" rounded="rounded-lg" sizes="48px" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold group-hover:text-brand">{c.name}</p>
                    <p className="text-xs text-white/60">
                      {[approval ? "Campaña esperando tu aprobación" : "", proposals ? `${proposals} propuesta${proposals > 1 ? "s" : ""} de precio` : "", vids ? `${vids} vídeo${vids > 1 ? "s" : ""} por revisar` : "", pubsToReview ? `${pubsToReview} publicaci${pubsToReview > 1 ? "ones" : "ón"} por revisar` : "", waiting ? `${waiting} esperando al creador` : ""].filter(Boolean).join(" · ")}
                    </p>
                  </div>
                  {mine > 0 && <span className="font-display text-xl font-extrabold text-brand">{mine}<span className="sr-only"> pendientes</span></span>}
                  <Icon name="chevron" size={16} className="-rotate-90 text-white/50" />
                </Link>
              </li>
              );
            })}
          </ul>
        </Panel>
      )}

      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <nav aria-label="Filtrar campañas" className="flex gap-1 text-sm">
          {[["all", "Todas", campaigns.length], ["active", "Abiertas", campaigns.filter((c) => open(c.status)).length], ["closed", "Cerradas", campaigns.filter((c) => !open(c.status)).length]].map(([k, l, count]) => (
            <Link key={k} href={`/app/artista/campanas?f=${k}`} aria-current={f === k ? "page" : undefined} className={`inline-flex min-h-11 items-center rounded-full px-3 text-xs font-semibold ${f === k ? "bg-white/10 text-white" : "text-white/60 hover:text-white"}`}>{l} {count}</Link>
          ))}
        </nav>
        <p className="text-xs text-white/60"><strong className="text-white">{totalVideos}</strong> vídeos aprobados{totalViews ? <> · <strong className="text-white">{formatNumber(totalViews)}</strong> views</> : null}</p>
      </div>

      {filtered.length ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filtered.map((c) => {
            const st = CAMPAIGN_STATUS[c.status];
            const k = countsOf(c.id);
            const b = budgetOf(c.id);
            const spent = b?.spent_cents ?? 0;
            // Mismo criterio que la barra de la ficha (BudgetProgress): lo usado en vídeos (gastado + en curso) frente a lo
            // que va a vídeos, sin contar la reserva de premios como «usado». Antes la lista la contaba y salía un 6 %
            // con la campaña sin empezar mientras la ficha decía 0 %.
            const prizes = b?.prize_reserved_cents ?? 0;
            const forVideos = c.budget_cents != null ? c.budget_cents - prizes : 0;
            const usedVideos = b?.budget_cents != null && b.free_cents != null ? Math.max(0, b.budget_cents - b.free_cents - prizes) : spent;
            const ratio = forVideos > 0 ? Math.min(1, usedVideos / forVideos) : 0;
            // Importes como los ve el artista: con el % de servicio de su organización dentro (reunión del 06/11/2026).
            const pct = bundle?.org.service_pct;
            const totalShown = toOrgGross(c.budget_cents, pct);
            return (
              <div key={c.id} className="group flex flex-col overflow-hidden rounded-2xl border border-white/10 bg-surface transition hover:border-brand/50">
                {/* La portada no es otro enlace: el título ya lleva a la campaña (#155). */}
                <CampaignCover image={c.cover_url} video={c.cover_video_url} className="aspect-[16/10]" rounded="rounded-none" lazy />
                <Link href={`/app/artista/campanas/${c.id}`} className="flex flex-1 flex-col gap-2 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate font-semibold group-hover:text-brand">{c.name}</p>
                      <p className="truncate text-xs text-white/60">{[c.artist_name, c.song_title].filter(Boolean).join(" – ")}{c.start_date ? ` · desde ${formatDateEs(c.start_date)}` : ""}{c.end_date ? ` · hasta ${formatDateEs(c.end_date)}` : ""}</p>
                    </div>
                    <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${st.tone}`}>{st.label}</span>
                  </div>
                  <div className="flex flex-wrap gap-1"><CampaignTypeBadge type={c.content_type} /><CampaignServiceBadges c={c} /></div>
                  <p className="text-xs text-white/70"><strong className="text-white">{k.accepted}</strong> creadores · <strong className="text-white">{k.approved}</strong> vídeos aprobados{k.requested ? <> · <span className="text-warn">{k.requested} propuestas</span></> : null}{k.submitted ? <> · <span className="text-warn">{k.submitted} vídeos por revisar</span></> : null}</p>
                  <BudgetBar total={totalShown} spent={totalShown != null ? Math.round(totalShown * ratio) : 0} label="quedan en la bolsa" usedLabel="Usado" />
                  {c.budget_cents == null && <p className="text-xs text-white/60">Sin bolsa definida{spent ? ` · gastado ${formatMoney(toOrgGross(spent, pct))}` : ""}</p>}
                </Link>
                <nav aria-label={`Accesos de ${c.name}`} className="grid grid-cols-4 divide-x divide-white/10 border-t border-white/10 text-[11px] font-semibold text-white/70">
                  {([["propuestas", "Propuestas", "referrals"], ["creadores", "Creadores", "user"], ["videos", "Vídeos", "videos"], ["dinero", "Dinero", "money"]] as const).map(([k, l, ic]) => (
                    <Link key={k} href={`/app/artista/campanas/${c.id}?t=${k}`} className="flex min-h-11 items-center justify-center gap-1 py-2 transition hover:bg-white/[.05] hover:text-white"><Icon name={ic} size={12} /> {l}</Link>
                  ))}
                </nav>
              </div>
            );
          })}
        </div>
      ) : (
        <EmptyState icon="campaigns" title="Todavía no hay campañas" text="Propón tu primera campaña: Ritmya la revisa y la publica para los creadores. También podemos prepararla contigo." action={bundle ? <Link href="/app/artista/campanas/nueva" className="btn-primary min-h-11">Nueva campaña</Link> : undefined} />
      )}
    </>
  );
}
