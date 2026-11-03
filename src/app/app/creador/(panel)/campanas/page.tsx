import Link from "next/link";
import { Banner, EmptyState, Notice } from "@/components/app/creator/ui";
import { BudgetBar, CampaignCover } from "@/components/app/creator/CampaignCover";
import { requireRole } from "@/lib/auth";
import { getMyCreator } from "@/lib/creators";
import { APPLICATION_STATUS, creatorFacingBudget, split } from "@/lib/economics";
import { formatEur } from "@/lib/pricing";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

export default async function CreatorCampaigns() {
  const s = await requireRole("creator");
  const [bundle, supabase] = await Promise.all([getMyCreator(s.userId), createClient()]);
  const approved = bundle?.creator.review_status === "approved";
  const [{ data: campaigns }, { data: apps }] = await Promise.all([
    supabase.from("campaigns").select("*").in("status", ["approved", "active"]).order("created_at", { ascending: false }),
    supabase.from("campaign_applications").select("*").eq("creator_id", s.userId),
  ]);
  const list = campaigns ?? [];
  // Gasto por campaña (en neto para creadores): vídeos aprobados × precio.
  const admin = createAdminClient();
  const { data: approvedVideos } = list.length ? await admin.from("campaign_videos").select("campaign_id, price_cents, platform_pct").in("campaign_id", list.map((c) => c.id)).eq("status", "approved") : { data: [] as { campaign_id: string; price_cents: number | null; platform_pct: number | null }[] };
  const spentNet = (id: string) => (approvedVideos ?? []).filter((v) => v.campaign_id === id).reduce((a, v) => a + (v.price_cents ?? 0), 0);
  const mine = list.filter((c) => apps?.some((a) => a.campaign_id === c.id && ["accepted", "requested", "countered"].includes(a.status)));
  const others = list.filter((c) => !mine.includes(c));

  const card = (c: (typeof list)[number]) => {
    const app = apps?.find((a) => a.campaign_id === c.id) ?? null;
    const net = creatorFacingBudget(c.budget_cents, Number(c.platform_pct));
    const st = app ? APPLICATION_STATUS[app.status] : null;
    return (
      <Link key={c.id} href={`/app/creador/campanas/${c.id}`} className="group flex flex-col overflow-hidden rounded-2xl border border-white/10 bg-surface transition hover:border-brand/50">
        <CampaignCover image={c.cover_url} video={c.cover_video_url} className="aspect-[16/10]" rounded="rounded-none" />
        <div className="flex flex-1 flex-col gap-2 p-4">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="truncate font-semibold group-hover:text-brand">{c.name}</p>
              <p className="truncate text-xs text-white/50">{[c.artist_name, c.song_title].filter(Boolean).join(" – ") || "—"}</p>
            </div>
            {st && <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${st.tone}`}>{st.label}</span>}
          </div>
          <BudgetBar total={net} spent={spentNet(c.id)} />
          <div className="mt-auto flex items-center justify-between pt-1 text-xs text-white/50">
            <span>{app?.agreed_cents ? `Tu precio: ${formatEur(app.agreed_cents)} → cobras ${formatEur(split(app.agreed_cents, Number(c.creator_pct), 0).creator_net_cents)}` : c.suggested_min_cents || c.suggested_max_cents ? `Orientación ${c.suggested_min_cents ? formatEur(c.suggested_min_cents) : "—"} – ${c.suggested_max_cents ? formatEur(c.suggested_max_cents) : "—"}` : "Tú propones tu precio"}</span>
            <span className="btn-secondary px-3 py-1 text-xs">Ver</span>
          </div>
        </div>
      </Link>
    );
  };

  return (
    <>
      <Banner icon="campaigns" title="Nuestras" highlight="campañas" subtitle="Canciones que buscan creadores como tú. Tú propones tu precio por vídeo; el artista lo acepta o te hace una contraoferta." />
      {!approved && (
        <div className="mb-6"><Notice tone="warn" title="Tu perfil aún no está aprobado">Puedes ver las campañas, pero para proponer tu precio necesitamos aprobar tu perfil primero.</Notice></div>
      )}
      {mine.length > 0 && (
        <section className="mb-8">
          <h2 className="mb-3 text-sm font-bold uppercase tracking-wide">Tus campañas</h2>
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{mine.map(card)}</div>
        </section>
      )}
      <section>
        {mine.length > 0 && <h2 className="mb-3 text-sm font-bold uppercase tracking-wide">Abiertas</h2>}
        {others.length ? (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{others.map(card)}</div>
        ) : mine.length ? (
          <p className="text-sm text-white/50">No hay más campañas abiertas ahora mismo.</p>
        ) : (
          <EmptyState icon="campaigns" title="Todavía no hay campañas abiertas" text="Estamos cerrando las primeras con artistas y sellos. Te avisamos por email y aquí en cuanto haya una que encaje con tu contenido." />
        )}
      </section>
    </>
  );
}
