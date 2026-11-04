import Link from "next/link";
import { Banner, EmptyState, Panel, SectionTitle } from "@/components/app/creator/ui";
import { BudgetBar, CampaignCover } from "@/components/app/creator/CampaignCover";
import { Icon } from "@/components/app/icons";
import { requireRole } from "@/lib/auth";
import { getMyOrg, getOrgCampaigns } from "@/lib/orgs";
import { CAMPAIGN_STATUS } from "@/lib/org-types";
import { formatMoney } from "@/lib/pricing";
import { createClient } from "@/lib/supabase/server";

export default async function ArtistCampaigns({ searchParams }: { searchParams: Promise<{ f?: string }> }) {
  const s = await requireRole("artist");
  const { f = "all" } = await searchParams;
  const bundle = await getMyOrg(s.userId);
  const campaigns = bundle ? await getOrgCampaigns(bundle.org.id) : [];
  const supabase = await createClient();
  const ids = campaigns.map((c) => c.id);
  const [{ data: apps }, { data: videos }, { data: txs }] = ids.length
    ? await Promise.all([
        supabase.from("campaign_applications").select("campaign_id, status").in("campaign_id", ids),
        supabase.from("campaign_videos").select("campaign_id, status, views").in("campaign_id", ids),
        // Bolsa consumida en neto (budget_used_cents): misma base que el control de aprobación (#135).
        supabase.from("org_transactions").select("campaign_id, budget_used_cents").in("campaign_id", ids).not("budget_used_cents", "is", null),
      ])
    : [{ data: [] as { campaign_id: string; status: string }[] }, { data: [] as { campaign_id: string; status: string; views: number | null }[] }, { data: [] as { campaign_id: string; budget_used_cents: number | null }[] }];
  const by = <T extends { campaign_id: string | null }>(xs: T[] | null, id: string): T[] => (xs ?? []).filter((x) => x.campaign_id === id);
  const toReview = campaigns
    .map((c) => ({ c, proposals: by(apps, c.id).filter((a) => a.status === "requested").length, vids: by(videos, c.id).filter((v) => v.status === "submitted").length, approval: c.status === "pending_approval" }))
    .filter((x) => x.proposals || x.vids || x.approval);
  const activeStates = ["approved", "active", "pending_approval", "paused"];
  const filtered = f === "active" ? campaigns.filter((c) => activeStates.includes(c.status)) : f === "closed" ? campaigns.filter((c) => !activeStates.includes(c.status)) : campaigns;
  const totalVideos = (videos ?? []).filter((v) => v.status === "approved").length;
  const totalViews = (videos ?? []).reduce((a, v) => a + (v.views ?? 0), 0);

  return (
    <>
      <Banner icon="campaigns" title="Tus" highlight="campañas" subtitle="Pagas solo por vídeos aprobados. Cada campaña tiene su bolsa y su equipo de creadores." />

      {toReview.length > 0 && (
        <Panel className="mb-6">
          <SectionTitle icon="bell" aside={`${toReview.reduce((a, x) => a + x.proposals + x.vids + (x.approval ? 1 : 0), 0)} pendientes`}>Te toca revisar</SectionTitle>
          <ul className="divide-y divide-white/10">
            {toReview.map(({ c, proposals, vids, approval }) => (
              <li key={c.id}>
                <Link href={`/app/artista/campanas/${c.id}${vids && !proposals ? "?t=videos" : "?t=propuestas"}`} className="group flex items-center gap-3 py-3">
                  <CampaignCover image={c.cover_url} video={null} className="h-12 w-12 shrink-0" rounded="rounded-lg" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold group-hover:text-brand">{c.name}</p>
                    <p className="text-xs text-white/50">{approval ? "Campaña esperando tu aprobación" : [proposals ? `${proposals} propuesta${proposals > 1 ? "s" : ""} de precio` : "", vids ? `${vids} vídeo${vids > 1 ? "s" : ""} por revisar` : ""].filter(Boolean).join(" · ")}</p>
                  </div>
                  <span className="font-display text-xl font-extrabold text-brand">{proposals + vids + (approval ? 1 : 0)}</span>
                  <Icon name="chevron" size={16} className="-rotate-90 text-white/30" />
                </Link>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-1 text-sm">
          {[["all", `Todas ${campaigns.length}`], ["active", `Activas ${campaigns.filter((c) => activeStates.includes(c.status)).length}`], ["closed", `Cerradas ${campaigns.filter((c) => !activeStates.includes(c.status)).length}`]].map(([k, l]) => (
            <Link key={k} href={`/app/artista/campanas?f=${k}`} className={`rounded-full px-3 py-1.5 text-xs font-semibold ${f === k ? "bg-white/10 text-white" : "text-white/50 hover:text-white"}`}>{l}</Link>
          ))}
        </div>
        <p className="text-xs text-white/45"><strong className="text-white">{totalVideos}</strong> vídeos aprobados{totalViews ? <> · <strong className="text-white">{totalViews.toLocaleString("es-ES")}</strong> views</> : null}</p>
      </div>

      {filtered.length ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filtered.map((c) => {
            const st = CAMPAIGN_STATUS[c.status];
            const a = by(apps, c.id);
            const v = by(videos, c.id);
            const spent = by(txs, c.id).reduce((x, t) => x + (t.budget_used_cents ?? 0), 0);
            return (
              <div key={c.id} className="group flex flex-col overflow-hidden rounded-2xl border border-white/10 bg-surface transition hover:border-brand/50">
                <Link href={`/app/artista/campanas/${c.id}`}><CampaignCover image={c.cover_url} video={c.cover_video_url} className="aspect-[16/9]" rounded="rounded-none" /></Link>
                <Link href={`/app/artista/campanas/${c.id}`} className="flex flex-1 flex-col gap-2 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate font-semibold group-hover:text-brand">{c.name}</p>
                      <p className="truncate text-xs text-white/50">{[c.artist_name, c.song_title].filter(Boolean).join(" – ")}{c.start_date ? ` · desde ${new Date(c.start_date).toLocaleDateString("es-ES")}` : ""}{c.end_date ? ` · hasta ${new Date(c.end_date).toLocaleDateString("es-ES")}` : ""}</p>
                    </div>
                    <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${st.tone}`}>{st.label}</span>
                  </div>
                  <p className="text-xs text-white/60"><strong className="text-white">{a.filter((x) => x.status === "accepted").length}</strong> creadores · <strong className="text-white">{v.filter((x) => x.status === "approved").length}</strong> vídeos aprobados{a.filter((x) => x.status === "requested").length ? <> · <span className="text-warn">{a.filter((x) => x.status === "requested").length} propuestas</span></> : null}{v.filter((x) => x.status === "submitted").length ? <> · <span className="text-warn">{v.filter((x) => x.status === "submitted").length} vídeos por revisar</span></> : null}</p>
                  <BudgetBar total={c.budget_cents} spent={spent} label="quedan en la bolsa" />
                  {c.budget_cents == null && <p className="text-xs text-white/45">Sin bolsa definida{spent ? ` · gastado ${formatMoney(spent)}` : ""}</p>}
                </Link>
                <div className="grid grid-cols-4 divide-x divide-white/10 border-t border-white/10 text-[11px] font-semibold text-white/60">
                  {([["propuestas", "Propuestas", "referrals"], ["creadores", "Creadores", "user"], ["videos", "Vídeos", "videos"], ["dinero", "Dinero", "money"]] as const).map(([k, l, ic]) => (
                    <Link key={k} href={`/app/artista/campanas/${c.id}?t=${k}`} className="flex items-center justify-center gap-1 py-2 transition hover:bg-white/[.05] hover:text-white"><Icon name={ic} size={12} /> {l}</Link>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <EmptyState icon="campaigns" title="Todavía no hay campañas" text="Viralizamos prepara cada campaña contigo y te avisa por email cuando esté lista para aprobar." />
      )}
    </>
  );
}
