import Link from "next/link";
import { Banner, EmptyState } from "@/components/app/creator/ui";
import { requireRole } from "@/lib/auth";
import { getMyOrg, getOrgCampaigns } from "@/lib/orgs";
import { CAMPAIGN_STATUS } from "@/lib/org-types";
import { formatEur } from "@/lib/pricing";
import { createClient } from "@/lib/supabase/server";

export default async function ArtistCampaigns() {
  const s = await requireRole("artist");
  const bundle = await getMyOrg(s.userId);
  const campaigns = bundle ? await getOrgCampaigns(bundle.org.id) : [];
  const supabase = await createClient();
  const { data: apps } = campaigns.length ? await supabase.from("campaign_applications").select("campaign_id, status").in("campaign_id", campaigns.map((c) => c.id)) : { data: [] as { campaign_id: string; status: string }[] };
  return (
    <>
      <Banner icon="campaigns" title="Mis" highlight="campañas" subtitle="Las que Viralizamos ha preparado para vosotros. Apruébalas, cancélalas o añade detalles." />
      {campaigns.length ? (
        <div className="grid gap-4 md:grid-cols-2">
          {campaigns.map((c) => {
            const st = CAMPAIGN_STATUS[c.status];
            const a = (apps ?? []).filter((x) => x.campaign_id === c.id);
            return (
              <Link key={c.id} href={`/app/artista/campanas/${c.id}`} className="group overflow-hidden rounded-2xl border border-white/10 bg-surface transition hover:border-brand/50">
                <div className="flex gap-4 p-5">
                  <div className="h-20 w-20 shrink-0 overflow-hidden rounded-xl bg-white/5">
                    {c.cover_url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={c.cover_url} alt="" className="h-full w-full object-cover" />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-2xl">🎵</div>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <span className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ${st.tone}`}>{st.label}</span>
                    <p className="mt-1.5 truncate font-semibold group-hover:text-brand">{c.name}</p>
                    <p className="truncate text-xs text-white/50">{[c.artist_name, c.song_title].filter(Boolean).join(" – ") || "—"}</p>
                    <p className="mt-2 text-xs text-white/60">{c.budget_cents ? `${formatEur(c.budget_cents)} · ` : ""}{a.filter((x) => x.status === "accepted").length} creadores dentro · {a.filter((x) => x.status === "requested").length} propuestas por decidir</p>
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      ) : (
        <EmptyState icon="campaigns" title="Todavía no hay campañas" text="Viralizamos prepara cada campaña contigo y te avisa por email cuando esté lista para aprobar." />
      )}
    </>
  );
}
