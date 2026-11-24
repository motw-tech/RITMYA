import Link from "next/link";
import { CampaignServiceBadges, CampaignFormatBadges } from "@/components/app/campaign/CampaignTypeBadge";
import { Banner, EmptyState, Panel, SectionTitle } from "@/components/app/creator/ui";
import { CampaignCover } from "@/components/app/creator/CampaignCover";
import { Icon } from "@/components/app/icons";
import { requireRole } from "@/lib/auth";
import { getMyOrg, getOrgCampaignList } from "@/lib/orgs";
import { CAMPAIGN_STATUS, OPEN_CAMPAIGN_STATES } from "@/lib/org-types";
import { formatMoney, formatNumber } from "@/lib/pricing";
import { campaignBar, toOrgGross } from "@/lib/economics";
import { upcomingPrizeReserveCents } from "@/lib/campaign-rules";
import { BudgetProgress } from "@/components/app/campaign/BudgetProgress";
import { formatDateEs } from "@/lib/dates";
import { createAdminClient } from "@/lib/supabase/admin";
import { must } from "@/lib/must";
import type { CampaignBudget } from "@/lib/database.types";
import { isAppRequest } from "@/lib/in-app";
import { SegmentedTabs } from "@/components/app/SegmentedTabs";
import { FormatIcon } from "@/components/app/FormatIcon";
import { campaignFormats, FORMAT_INFO } from "@/lib/campaign-formats";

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

  // App de iOS (especificación de RITMYA, Mis campañas): resumen de todas en azul, En marcha / Pasadas y una tarjeta por
  // campaña con lo gastado, lo que queda, «Revisar» y «Ampliar».
  if (await isAppRequest()) {
    const pct = bundle?.org.service_pct;
    const money = (cents: number) => formatMoney(toOrgGross(cents, pct));
    const paidNet = campaigns.reduce((a, c) => a + (budgetOf(c.id)?.spent_cents ?? 0), 0);
    const cpm = totalViews > 0 && paidNet > 0 ? toOrgGross(paidNet, pct) / totalViews * 1000 : null;
    const pendingIds = new Set(toReview.filter((x) => x.proposals || x.vids || x.pubsToReview || x.approval).map((x) => x.c.id));
    const isOwner = bundle?.membership.role === "owner";
    const card = (c: (typeof campaigns)[number], past: boolean) => {
      const k = countsOf(c.id);
      const b = budgetOf(c.id);
      const prizes = b ? (b.prize_reserved_cents ?? 0) + upcomingPrizeReserveCents(c.status, b) : 0;
      const usedVideos = b ? b.spent_cents + b.pending_cents + (b.unpaid_cents ?? 0) + (b.agreed_reserved_cents ?? 0) : 0;
      const bar = campaignBar(c.budget_cents, prizes, usedVideos, pct);
      const x = toReview.find((t) => t.c.id === c.id);
      const formats = campaignFormats(c);
      const st = CAMPAIGN_STATUS[c.status];
      return (
        <li key={c.id} className="vz-app-card p-3">
          <div className="flex gap-3">
            <div className="relative shrink-0">
              <CampaignCover image={c.cover_url} video={null} className="h-20 w-20" rounded="rounded-2xl" sizes="80px" />
              {pendingIds.has(c.id) && <span className="absolute -right-1 -top-1 h-3.5 w-3.5 rounded-full border-2 border-surface bg-brand" aria-label="Tienes algo por hacer" />}
            </div>
            <div className="min-w-0 flex-1">
              <p className="line-clamp-2 text-[17px] font-extrabold leading-tight">{c.name}</p>
              <p className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-1.5 text-[13px] text-muted">
                {[c.artist_name, formats.length ? formats.map((f) => FORMAT_INFO[f].label).join(" o ") : null, c.end_date ? `hasta el ${formatDateEs(c.end_date)}` : null].filter(Boolean).join(" · ")}
                {formats.map((f) => <FormatIcon key={f} format={f} size={13} />)}
              </p>
              <p className="mt-1 text-sm"><strong className="tabular-nums">{formatNumber(Number(k.views ?? 0))}</strong> views{!past && st ? <span className={`ml-2 rounded-full px-2 py-0.5 text-[11px] font-semibold ${st.tone}`}>{st.label}</span> : null}</p>
            </div>
          </div>
          {/* Fase 4 (especificación de RITMYA): campaña que Ritmya ha preparado y espera la aprobación del artista. */}
          {x?.approval && <p className="mt-3 rounded-2xl bg-cream px-3 py-2 text-[13px] font-semibold">Nueva campaña para aprobar: Ritmya la ha preparado para ti. Los creadores no la ven hasta que la apruebes.</p>}
          {bar && (
            <div className="mt-3">
              <div className="vz-app-track" role="img" aria-label={`${bar.pct} % gastado`}><span style={{ width: `${Math.max(2, bar.pct)}%` }} /></div>
              <div className="mt-1.5 flex justify-between text-[13px] text-muted"><span>{bar.pct} % gastado</span><span>Quedan {formatMoney(bar.left)} de {formatMoney(bar.total)}</span></div>
            </div>
          )}
          <div className="mt-3 grid grid-cols-2 gap-2">
            {past ? (
              <Link href={`/app/artista/campanas/${c.id}/informe`} className="vz-app-btn-ghost vz-app-btn-sm col-span-2">Ver informe</Link>
            ) : (
              <>
                <Link href={x?.approval ? `/app/artista/campanas/${c.id}` : x ? reviewHref(x) : `/app/artista/campanas/${c.id}`} className="vz-app-btn vz-app-btn-sm">{x?.approval ? "Revisar y aprobar" : "Revisar"}</Link>
                {isOwner && c.budget_cents != null ? <Link href={`/app/artista/campanas/${c.id}?ampliar=1`} className="vz-app-btn-ghost vz-app-btn-sm"><Icon name="banknote" size={18} /> Ampliar</Link> : <Link href={`/app/artista/campanas/${c.id}/informe`} className="vz-app-btn-ghost vz-app-btn-sm">Informe</Link>}
              </>
            )}
          </div>
        </li>
      );
    };
    const running = campaigns.filter((c) => open(c.status));
    const past = campaigns.filter((c) => !open(c.status));
    const empty = (t: string) => <p className="vz-app-card px-5 py-6 text-center text-[15px] text-muted">{t}</p>;
    return (
      <>
        <h1 className="vz-app-h1 mb-4">Mis campañas</h1>
        <section className="vz-app-dark mb-5 grid grid-cols-2 gap-3 px-5 py-5" aria-label="Resumen de todas las campañas">
          <div><p className="text-xs opacity-75">Views</p><p className="text-2xl font-extrabold tabular-nums">{formatNumber(totalViews)}</p></div>
          <div><p className="text-xs opacity-75">Pagado</p><p className="text-2xl font-extrabold tabular-nums">{money(paidNet)}</p></div>
          <div><p className="text-xs opacity-75">Vídeos aprobados</p><p className="text-2xl font-extrabold tabular-nums">{totalVideos}</p></div>
          <div><p className="text-xs opacity-75">Coste por 1.000 views</p><p className="text-2xl font-extrabold tabular-nums">{cpm != null ? formatMoney(Math.round(cpm)) : "—"}</p></div>
        </section>
        <SegmentedTabs
          label="Campañas"
          initial={f === "closed" ? "pasadas" : "marcha"}
          segments={[{ id: "marcha", label: "En marcha", dot: pendingIds.size > 0 }, { id: "pasadas", label: "Pasadas" }]}
          panels={[
            running.length ? <ul className="space-y-3">{running.map((c) => card(c, false))}</ul> : empty("Aún no tienes campañas en marcha. Crea una con el botón del centro."),
            past.length ? <ul className="space-y-3">{past.map((c) => card(c, true))}</ul> : empty("Aquí verás las campañas terminadas, con su informe."),
          ]}
        />
      </>
    );
  }

  return (
    <>
      <Banner icon="campaigns" title="Tus" highlight="campañas" subtitle="Pagas solo por vídeos aprobados. Cada campaña tiene su bolsa y su equipo de creadores." action={bundle ? <Link href="/app/artista/campanas/nueva" className="btn-primary min-h-11">Nueva campaña</Link> : undefined} />

      {toReview.length > 0 && (
        <Panel className="mb-6">
          <SectionTitle icon="bell" aside={pendingTotal ? `${pendingTotal} pendientes` : undefined}>Te toca revisar</SectionTitle>
          <ul className="divide-y divide-border">
            {toReview.map((x) => {
              const { c, proposals, vids, pubsToReview, approval, waiting } = x;
              const mine = proposals + vids + pubsToReview + (approval ? 1 : 0);
              return (
              <li key={c.id}>
                <Link href={reviewHref(x)} className="group flex min-h-11 items-center gap-3 py-3">
                  <CampaignCover image={c.cover_url} video={null} className="h-12 w-12 shrink-0" rounded="rounded-lg" sizes="48px" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold group-hover:text-brand">{c.name}</p>
                    <p className="text-xs text-muted">
                      {[approval ? "Campaña esperando tu aprobación" : "", proposals ? `${proposals} propuesta${proposals > 1 ? "s" : ""} de precio` : "", vids ? `${vids} vídeo${vids > 1 ? "s" : ""} por revisar` : "", pubsToReview ? `${pubsToReview} publicaci${pubsToReview > 1 ? "ones" : "ón"} por revisar` : "", waiting ? `${waiting} esperando al creador` : ""].filter(Boolean).join(" · ")}
                    </p>
                  </div>
                  {mine > 0 && <span className="text-xl font-semibold text-brand">{mine}<span className="sr-only"> pendientes</span></span>}
                  <Icon name="chevron" size={16} className="-rotate-90 text-muted" />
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
            <Link key={k} href={`/app/artista/campanas?f=${k}`} scroll={false} aria-current={f === k ? "page" : undefined} className={`inline-flex min-h-11 items-center rounded-full px-3 text-xs font-semibold ${f === k ? "bg-foreground/[0.07] text-foreground" : "text-muted hover:text-foreground"}`}>{l} {count}</Link>
          ))}
        </nav>
        <p className="text-xs text-muted"><strong className="text-foreground">{totalVideos}</strong> vídeos aprobados{totalViews ? <> · <strong className="text-foreground">{formatNumber(totalViews)}</strong> views</> : null}</p>
      </div>

      {filtered.length ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filtered.map((c) => {
            const st = CAMPAIGN_STATUS[c.status];
            const k = countsOf(c.id);
            const b = budgetOf(c.id);
            const spent = b?.spent_cents ?? 0;
            // Misma barra que la ficha (docs/precios-y-comisiones.md): premios desde el inicio y lo usado en vídeos.
            // Igual que en la ficha: los premios también en borrador o en revisión, y lo usado = gastado + pendiente.
            const prizes = b ? (b.prize_reserved_cents ?? 0) + upcomingPrizeReserveCents(c.status, b) : 0;
            const usedVideos = b ? b.spent_cents + b.pending_cents + (b.unpaid_cents ?? 0) + (b.agreed_reserved_cents ?? 0) : spent;
            // Importes como los ve el artista: con el % de servicio de su organización dentro (reunión del 06/11/2026).
            const pct = bundle?.org.service_pct;
            return (
              <div key={c.id} className="group flex flex-col overflow-hidden rounded-xl border border-border bg-surface transition hover:border-brand/50">
                {/* La portada no es otro enlace: el título ya lleva a la campaña (#155). */}
                <CampaignCover image={c.cover_url} video={c.cover_video_url} className="aspect-[16/10]" rounded="rounded-none" lazy />
                <Link href={`/app/artista/campanas/${c.id}`} className="flex flex-1 flex-col gap-2 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate font-semibold group-hover:text-brand">{c.name}</p>
                      <p className="truncate text-xs text-muted">{[c.artist_name, c.song_title].filter(Boolean).join(" – ")}{c.start_date ? ` · desde ${formatDateEs(c.start_date)}` : ""}{c.end_date ? ` · hasta ${formatDateEs(c.end_date)}` : ""}</p>
                    </div>
                    <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${st.tone}`}>{st.label}</span>
                  </div>
                  <div className="flex flex-wrap gap-1"><CampaignFormatBadges c={c} /><CampaignServiceBadges c={c} /></div>
                  <p className="text-xs text-foreground/80"><strong className="text-foreground">{k.accepted}</strong> creadores · <strong className="text-foreground">{k.approved}</strong> vídeos aprobados{k.requested ? <> · <span className="text-warn">{k.requested} propuestas</span></> : null}{k.submitted ? <> · <span className="text-warn">{k.submitted} vídeos por revisar</span></> : null}</p>
                  <BudgetProgress compact bar={campaignBar(c.budget_cents, prizes, usedVideos, pct)} />
                  {c.budget_cents == null && <p className="text-xs text-muted">Sin bolsa definida{spent ? ` · gastado ${formatMoney(toOrgGross(spent, pct))}` : ""}</p>}
                </Link>
                <nav aria-label={`Accesos de ${c.name}`} className="grid grid-cols-4 divide-x divide-border border-t border-border text-[11px] font-semibold text-foreground/80">
                  {([["propuestas", "Propuestas", "referrals"], ["creadores", "Creadores", "user"], ["videos", "Vídeos", "videos"], ["dinero", "Dinero", "money"]] as const).map(([k, l, ic]) => (
                    <Link key={k} href={`/app/artista/campanas/${c.id}?t=${k}`} className="flex min-h-11 flex-col items-center justify-center gap-0.5 py-2 transition min-[380px]:flex-row min-[380px]:gap-1 hover:bg-foreground/[0.05] hover:text-foreground"><Icon name={ic} size={12} /> {l}</Link>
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
