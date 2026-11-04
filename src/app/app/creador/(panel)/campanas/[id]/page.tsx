import Link from "next/link";
import { notFound } from "next/navigation";
import { Notice, Panel, SectionTitle } from "@/components/app/creator/ui";
import { BudgetBar, CampaignCover } from "@/components/app/creator/CampaignCover";
import { Icon } from "@/components/app/icons";
import { requireRole } from "@/lib/auth";
import { getMyCreator } from "@/lib/creators";
import { VIDEO_STATUS, creatorFacingBudget, deliveryLabel } from "@/lib/economics";
import { formatEur, proposalRange } from "@/lib/pricing";
import { getPricingParams } from "@/lib/config";
import { CampaignLeaderboard } from "@/components/app/creator/Leaderboard";
import { campaignRanking } from "@/lib/ranking";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { Proposal } from "../ApplyButton";
import { VideoSubmit } from "../../videos/VideoSubmit";
import { LeaveButton } from "./LeaveButton";
import { BonusHint } from "@/components/app/creator/BonusHint";

export default async function CreatorCampaignPage({ params }: { params: Promise<{ id: string }> }) {
  const s = await requireRole("creator");
  const { id } = await params;
  const [bundle, supabase, pricing] = await Promise.all([getMyCreator(s.userId), createClient(), getPricingParams()]);
  const { data: c } = await supabase.rpc("creator_campaigns").eq("id", id).maybeSingle();
  if (!c) notFound();
  const [{ data: app }, { data: myVideos }] = await Promise.all([
    supabase.from("campaign_applications").select("*").eq("campaign_id", c.id).eq("creator_id", s.userId).maybeSingle(),
    supabase.from("campaign_videos").select("*").eq("campaign_id", c.id).eq("creator_id", s.userId).order("created_at", { ascending: false }),
  ]);
  const admin = createAdminClient();
  const [{ data: spentRaw }, { count: creatorsIn }] = await Promise.all([
    admin.rpc("campaign_spent", { p_campaign: c.id }),
    admin.from("campaign_applications").select("id", { count: "exact", head: true }).eq("campaign_id", c.id).eq("status", "accepted"),
  ]);
  const approved = bundle?.creator.review_status === "approved";
  const net = creatorFacingBudget(c.budget_cents, Number(c.platform_pct));
  // Bolsa consumida en neto (lo que han recibido los creadores), la misma cifra que usa la aprobación.
  const spentNet = Number(spentRaw ?? 0);
  const range = proposalRange(bundle?.creator.suggested_price_cents ?? bundle?.creator.price_cents ?? null, c.suggested_min_cents, c.suggested_max_cents, pricing);
  const ranking = await campaignRanking(c.id);
  const isIn = app?.status === "accepted";
  const open = c.status === "approved" || c.status === "active";
  const rules = (c.rules ?? "").split("\n").map((r) => r.trim()).filter(Boolean);
  const overdue = isIn && app?.deadline_at && new Date(app.deadline_at) < new Date() && !(myVideos ?? []).length;
  const maxReached = c.max_videos_per_creator != null && (myVideos ?? []).filter((v) => v.status !== "rejected").length >= c.max_videos_per_creator;

  return (
    <>
      <Link href="/app/creador/campanas" className="mb-4 inline-flex items-center gap-1 text-xs text-white/50 hover:text-white"><Icon name="arrow" size={14} className="rotate-180" /> Volver a campañas</Link>

      <div className="grid gap-0 overflow-hidden rounded-2xl border border-white/10 bg-surface lg:grid-cols-[minmax(0,440px)_1fr]">
        <CampaignCover image={c.cover_url} video={c.cover_video_url} className="aspect-[16/10] lg:aspect-[4/5] lg:max-h-[560px]" rounded="rounded-none" />
        <div className="flex flex-col gap-4 p-6 sm:p-8">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${open ? "bg-ok/15 text-ok" : "bg-white/10 text-white/60"}`}>{open ? "Activa" : "Cerrada"}</span>
            <Icon name="tiktok" size={14} className="text-white/60" />
            {c.end_date && <span className="text-[11px] text-white/45">hasta el {new Date(c.end_date).toLocaleDateString("es-ES")}</span>}
          </div>
          <div>
            <h1 className="font-display text-2xl font-extrabold leading-tight sm:text-3xl">{c.name}</h1>
            <p className="mt-1 text-sm text-white/55">{[c.artist_name, c.song_title].filter(Boolean).join(" – ")}</p>
          </div>
          <div>
            <p className="text-[11px] uppercase tracking-wide text-white/45">Bolsa para creadores</p>
            <p className="font-display text-3xl font-extrabold">{net != null ? formatEur(net) : "—"}</p>
            <div className="mt-2"><BudgetBar total={net} spent={spentNet} /></div>
            <p className="mt-1 text-[11px] text-white/45">{creatorsIn ?? 0} creadores dentro{c.max_creators ? ` · máx. ${c.max_creators}` : ""} · plazo del primer vídeo: {deliveryLabel(c.delivery_days)} desde que te aceptan{c.max_videos_per_creator ? ` · máx. ${c.max_videos_per_creator} vídeos por creador` : ""}</p>
          </div>
          <div className="mt-auto space-y-3">
            {open ? (
              <Proposal campaignId={c.id} app={app ?? null} canApply={approved} reason={approved ? undefined : "Perfil pendiente de aprobar"} minCents={range.minCents} maxCents={range.maxCents} suggestedCents={range.suggestedCents} />
            ) : (
              <p className="text-sm text-white/50">Esta campaña ya no admite creadores.</p>
            )}
            {app && ["requested", "countered", "accepted"].includes(app.status) && <LeaveButton campaignId={c.id} accepted={isIn} />}
            {app?.status === "removed" && <Notice tone="danger" title="Te han dado de baja de esta campaña">{app.counter_note}</Notice>}
          </div>
        </div>
      </div>

      {overdue && (
        <div className="mt-6"><Notice tone="danger" title="Estás fuera de plazo">Tenías hasta el {new Date(app!.deadline_at!).toLocaleString("es-ES", { dateStyle: "short", timeStyle: "short" })} para subir tu primer vídeo. Súbelo cuanto antes: el artista puede darte un aviso o darte de baja.</Notice></div>
      )}
      {isIn && !overdue && app?.deadline_at && !(myVideos ?? []).length && (
        <div className="mt-6"><Notice tone="info" title={`Tienes hasta el ${new Date(app.deadline_at).toLocaleString("es-ES", { dateStyle: "short", timeStyle: "short" })} para subir tu primer vídeo`}>Cobras {formatEur(app.agreed_cents)} por cada vídeo aprobado.</Notice></div>
      )}

      <div className="mt-6 grid gap-6 lg:grid-cols-[1.2fr_1fr]">
        <div className="space-y-6">
          <Panel>
            <SectionTitle icon="videos">Qué tiene que tener tu vídeo</SectionTitle>
            <p className="whitespace-pre-wrap text-sm text-white/75">{c.brief || "El artista aún no ha publicado el brief."}</p>
            {(c.sound_url || c.material_url) && (
              <div className="mt-4 flex flex-wrap gap-2">
                {c.sound_url && <a href={c.sound_url} target="_blank" rel="noreferrer" className="btn-secondary text-xs"><Icon name="tiktok" size={14} /> Abrir el sound</a>}
                {c.material_url && <a href={c.material_url} target="_blank" rel="noreferrer" className="btn-secondary text-xs"><Icon name="external" size={14} /> Material de la campaña</a>}
              </div>
            )}
          </Panel>

          {isIn && (
            <Panel>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <SectionTitle icon="upload">Tus vídeos en esta campaña</SectionTitle>
                {open && !maxReached && <VideoSubmit campaignId={c.id} userId={s.userId} compact={(myVideos ?? []).length > 0} />}
              </div>
              {maxReached && <p className="mb-3 text-xs text-white/50">Has llegado al máximo de vídeos de esta campaña.</p>}
              {myVideos?.length ? (
                <ul className="divide-y divide-white/10 text-sm">
                  {myVideos.map((v) => {
                    const vs = VIDEO_STATUS[v.status];
                    return (
                      <li key={v.id} className="flex flex-wrap items-center gap-3 py-2.5">
                        <div className="min-w-0 flex-1">
                          <p className="truncate">{v.video_url ? <a href={v.video_url} target="_blank" rel="noreferrer" className="text-brand hover:underline">{v.video_url}</a> : "Archivo subido para revisión"}</p>
                          <p className="text-xs text-white/50">{new Date(v.created_at).toLocaleString("es-ES")}{v.org_comment ? ` · Comentario: ${v.org_comment}` : ""}</p>
                        </div>
                        <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${vs.tone}`}>{vs.label}</span>
                        {v.status === "approved" && <span className="text-xs font-semibold text-ok">+{formatEur(v.price_cents)}</span>}
                        {v.status === "changes_requested" && open && <VideoSubmit campaignId={c.id} userId={s.userId} resubmitOf={v.id} compact />}
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="text-sm text-white/50">Aún no has subido ningún vídeo.</p>
              )}
            </Panel>
          )}
        </div>

        <div className="space-y-6">
          <Panel>
            <SectionTitle icon="shield">Reglas</SectionTitle>
            <ul className="divide-y divide-white/10 text-sm">
              {rules.map((r, i) => (
                <li key={i} className="flex items-start gap-2 py-2"><Icon name="check" size={14} className="mt-0.5 shrink-0 text-brand" />{r}</li>
              ))}
              <li className="flex items-center justify-between py-2 text-white/70"><span>Plazo del primer vídeo</span><strong className="text-white">{deliveryLabel(c.delivery_days)}</strong></li>
              {c.max_videos_per_creator != null && <li className="flex items-center justify-between py-2 text-white/70"><span>Máx. vídeos por creador</span><strong className="text-white">{c.max_videos_per_creator}</strong></li>}
              {c.end_date && <li className="flex items-center justify-between py-2 text-white/70"><span>Termina</span><strong className="text-white">{new Date(c.end_date).toLocaleDateString("es-ES")}</strong></li>}
              {c.hashtags?.length ? <li className="flex items-center justify-between gap-3 py-2 text-white/70"><span>Hashtags obligatorios</span><strong className="text-right text-white">{c.hashtags.map((h) => `#${h}`).join(" ")}</strong></li> : null}
              <BonusHint creatorId={s.userId} priceCents={app?.agreed_cents ?? app?.proposed_cents ?? range.suggestedCents ?? null} fixed={isIn ? { target: app?.bonus_target_views ?? null, cents: app?.bonus_cents ?? null } : null} />
            </ul>
          </Panel>
          <Panel>
            <SectionTitle icon="sparkles" aside="Puntos de esta campaña">Top creadores</SectionTitle>
            <CampaignLeaderboard rows={ranking} meId={s.userId} />
          </Panel>
        </div>
      </div>
    </>
  );
}
