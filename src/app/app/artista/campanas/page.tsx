import Link from "next/link";
import { Banner, EmptyState, Panel, SectionTitle } from "@/components/app/creator/ui";
import { BudgetBar, CampaignCover } from "@/components/app/creator/CampaignCover";
import { Icon } from "@/components/app/icons";
import { requireRole } from "@/lib/auth";
import { getMyOrg, getOrgCampaignList, orgCampaignBudgets } from "@/lib/orgs";
import { CAMPAIGN_STATUS, OPEN_CAMPAIGN_STATES } from "@/lib/org-types";
import { formatMoney, formatNumber } from "@/lib/pricing";
import { formatDateEs } from "@/lib/dates";
import { createClient } from "@/lib/supabase/server";
import { fetchAll, inChunks } from "@/lib/paginate";
import type { CampaignBudget } from "@/lib/database.types";

export default async function ArtistCampaigns({ searchParams }: { searchParams: Promise<{ f?: string }> }) {
  const s = await requireRole("artist");
  const { f = "all" } = await searchParams;
  const bundle = await getMyOrg(s);
  const [campaigns, supabase] = await Promise.all([bundle ? getOrgCampaignList(bundle.org.id) : [], createClient()]);
  const ids = campaigns.map((c) => c.id);
  // Solo columnas ligeras para contar (#257), por lotes de campañas y paginando: sin el tope de 1000 filas ni URLs
  // demasiado largas con muchas campañas.
  const all = <T,>(run: (ids: string[], from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>) =>
    inChunks<T>(ids, (chunkIds) => fetchAll<T>((from, to) => run(chunkIds, from, to)).then((data) => ({ data, error: null })));
  const [apps, videos, budgets, pubs] = await Promise.all([
    all<{ campaign_id: string; status: string }>((c, a, b) => supabase.from("campaign_applications").select("campaign_id, status").in("campaign_id", c).in("status", ["requested", "countered", "accepted"]).order("id").range(a, b)),
    all<{ campaign_id: string; status: string; views: number | null }>((c, a, b) => supabase.from("campaign_videos").select("campaign_id, status, views").in("campaign_id", c).in("status", ["submitted", "changes_requested", "approved"]).order("id").range(a, b)),
    // Bolsa de cada campaña (campaign_budget, por lotes): «quedan» es lo mismo que «Libre» en la ficha, con lo
    // comprometido descontado (vídeos en revisión, aprobados sin pagar y bonus reservados), no solo lo gastado.
    // Las campañas salen de getOrgCampaignList de la organización de la persona (getMyOrg ya comprobó que es miembro).
    bundle ? orgCampaignBudgets(bundle.org.id, ids) : new Map<string, CampaignBudget>(),
    // Publicaciones que la verificación automática dejó para revisión manual (#326): mismo criterio que el badge
    // del menú (orgPendingCounts) y el filtro «Publicación por revisar» de la campaña.
    all<{ campaign_id: string }>((c, a, b) => supabase.from("campaign_videos").select("campaign_id").in("campaign_id", c).eq("status", "approved").eq("publication_status", "submitted").not("verification", "is", null).order("id").range(a, b)),
  ]);
  // Agrupadas por campaña en una sola pasada (antes, un filter por campaña y lista).
  const group = <T extends { campaign_id: string | null }>(xs: T[] | null): Map<string, T[]> => {
    const m = new Map<string, T[]>();
    for (const x of xs ?? []) if (x.campaign_id) (m.get(x.campaign_id) ?? m.set(x.campaign_id, []).get(x.campaign_id)!).push(x);
    return m;
  };
  const [appsBy, videosBy, pubsBy] = [group(apps), group(videos), group(pubs)];
  const by = <T,>(m: Map<string, T[]>, id: string): T[] => m.get(id) ?? [];
  const n = (xs: { status: string }[], st: string) => xs.filter((x) => x.status === st).length;
  const toReview = campaigns
    .map((c) => {
      const a = by(appsBy, c.id);
      const v = by(videosBy, c.id);
      return { c, proposals: n(a, "requested"), vids: n(v, "submitted"), pubsToReview: by(pubsBy, c.id).length, approval: c.status === "pending_approval", countered: n(a, "countered"), changes: n(v, "changes_requested"), waiting: n(a, "countered") + n(v, "changes_requested") };
    })
    .filter((x) => x.proposals || x.vids || x.pubsToReview || x.approval || x.waiting);
  const open = (st: string) => (OPEN_CAMPAIGN_STATES as string[]).includes(st);
  const filtered = f === "active" ? campaigns.filter((c) => open(c.status)) : f === "closed" ? campaigns.filter((c) => !open(c.status)) : campaigns;
  const totalVideos = (videos ?? []).filter((v) => v.status === "approved").length;
  const totalViews = (videos ?? []).reduce((a, v) => a + (v.views ?? 0), 0);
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
                  <CampaignCover image={c.cover_url} video={null} className="h-12 w-12 shrink-0" rounded="rounded-lg" />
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
            const a = by(appsBy, c.id);
            const v = by(videosBy, c.id);
            const b = budgets.get(c.id);
            const spent = b?.spent_cents ?? 0;
            // Usado = bolsa − libre (gastado + en revisión + comprometido): lo que queda es «Libre» en la ficha.
            const used = b?.budget_cents != null && b.free_cents != null ? b.budget_cents - b.free_cents : spent;
            return (
              <div key={c.id} className="group flex flex-col overflow-hidden rounded-2xl border border-white/10 bg-surface transition hover:border-brand/50">
                {/* La portada no es otro enlace: el título ya lleva a la campaña (#155). */}
                <CampaignCover image={c.cover_url} video={c.cover_video_url} className="aspect-[16/9]" rounded="rounded-none" lazy />
                <Link href={`/app/artista/campanas/${c.id}`} className="flex flex-1 flex-col gap-2 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate font-semibold group-hover:text-brand">{c.name}</p>
                      <p className="truncate text-xs text-white/60">{[c.artist_name, c.song_title].filter(Boolean).join(" – ")}{c.start_date ? ` · desde ${formatDateEs(c.start_date)}` : ""}{c.end_date ? ` · hasta ${formatDateEs(c.end_date)}` : ""}</p>
                    </div>
                    <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${st.tone}`}>{st.label}</span>
                  </div>
                  <p className="text-xs text-white/70"><strong className="text-white">{n(a, "accepted")}</strong> creadores · <strong className="text-white">{n(v, "approved")}</strong> vídeos aprobados{n(a, "requested") ? <> · <span className="text-warn">{n(a, "requested")} propuestas</span></> : null}{n(v, "submitted") ? <> · <span className="text-warn">{n(v, "submitted")} vídeos por revisar</span></> : null}</p>
                  <BudgetBar total={c.budget_cents} spent={used} label="quedan en la bolsa" usedLabel="Usado" />
                  {c.budget_cents == null && <p className="text-xs text-white/60">Sin bolsa definida{spent ? ` · gastado ${formatMoney(spent)}` : ""}</p>}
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
        <EmptyState icon="campaigns" title="Todavía no hay campañas" text="Propón tu primera campaña: Viralizamos la revisa y la publica para los creadores. También podemos prepararla contigo." action={bundle ? <Link href="/app/artista/campanas/nueva" className="btn-primary min-h-11">Nueva campaña</Link> : undefined} />
      )}
    </>
  );
}
