import Link from "next/link";
import { notFound } from "next/navigation";
import { Banner, Notice, Panel, SectionTitle, Tile } from "@/components/app/creator/ui";
import { Icon } from "@/components/app/icons";
import { requireRole } from "@/lib/auth";
import { getMyOrg } from "@/lib/orgs";
import { CAMPAIGN_STATUS } from "@/lib/org-types";
import { APPLICATION_STATUS, VIDEO_STATUS, split } from "@/lib/economics";
import { campaignSpend } from "@/lib/campaign-flow";
import { formatEur, formatNumber } from "@/lib/pricing";
import { primaryAccount } from "@/lib/creators";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { Decide } from "./Decide";
import { CreatorTools, OrgFileLink, ProposalDecision, VideoDecision } from "./Review";
import { MoneySplit } from "@/components/app/creator/MoneySplit";

export default async function ArtistCampaignDetail({ params }: { params: Promise<{ id: string }> }) {
  const s = await requireRole("artist");
  const { id } = await params;
  const bundle = await getMyOrg(s.userId);
  if (!bundle) notFound();
  const supabase = await createClient();
  const { data: c } = await supabase.from("campaigns").select("*").eq("id", id).eq("org_id", bundle.org.id).maybeSingle();
  if (!c) notFound();
  const [{ data: apps }, { data: videos }, spend] = await Promise.all([
    supabase.from("campaign_applications").select("*").eq("campaign_id", c.id).neq("status", "withdrawn").order("created_at"),
    supabase.from("campaign_videos").select("*").eq("campaign_id", c.id).order("created_at", { ascending: false }),
    campaignSpend(c.id, Number(c.platform_pct)),
  ]);
  const admin = createAdminClient();
  const ids = [...new Set([...(apps ?? []).map((a) => a.creator_id), ...(videos ?? []).map((v) => v.creator_id)])];
  const [{ data: creators }, { data: accounts }] = await Promise.all([
    ids.length ? admin.from("creators").select("user_id, display_name, avatar_url, niches, audience_country").in("user_id", ids) : Promise.resolve({ data: [] as never[] }),
    ids.length ? admin.from("creator_accounts").select("*").in("creator_id", ids) : Promise.resolve({ data: [] as never[] }),
  ]);
  const cr = (uid: string) => creators?.find((x) => x.user_id === uid);
  const st = CAMPAIGN_STATUS[c.status];
  const platformPct = Number(c.platform_pct);
  const creatorPct = Number(c.creator_pct);
  const accepted = (apps ?? []).filter((a) => a.status === "accepted");
  const pendingProps = (apps ?? []).filter((a) => a.status === "requested");
  const pendingVideos = (videos ?? []).filter((v) => v.status === "submitted");
  const remaining = c.budget_cents != null ? c.budget_cents - spend.spent_cents : null;

  return (
    <>
      <Banner icon="campaigns" title={c.name} subtitle={[c.artist_name, c.song_title].filter(Boolean).join(" – ") || "Campaña"} action={<span className={`rounded-full px-3 py-1 text-xs font-semibold ${st.tone}`}>{st.label}</span>} />

      {c.status === "pending_approval" && (
        <div className="mb-6"><Notice tone="warn" title="Esta campaña espera tu aprobación">Revisa el brief, la bolsa y las fechas. Si falta algo, escríbelo en los detalles antes de aprobar.</Notice></div>
      )}
      {(pendingProps.length > 0 || pendingVideos.length > 0) && c.status !== "pending_approval" && (
        <div className="mb-6"><Notice tone="info" title={`${pendingProps.length ? `${pendingProps.length} propuesta${pendingProps.length > 1 ? "s" : ""} de precio` : ""}${pendingProps.length && pendingVideos.length ? " y " : ""}${pendingVideos.length ? `${pendingVideos.length} vídeo${pendingVideos.length > 1 ? "s" : ""}` : ""} esperando tu decisión`}>Acepta, haz contraoferta o rechaza cada propuesta; aprueba o pide cambios en cada vídeo.</Notice></div>
      )}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Tile icon="money" label="Bolsa de la campaña" value={c.budget_cents != null ? formatEur(c.budget_cents) : "—"} hint="Lo que pagas en total" tone="brand" />
        <Tile icon="check" label="Gastado" value={formatEur(spend.spent_cents)} hint={`${(videos ?? []).filter((v) => v.status === "approved").length} vídeos aprobados`} />
        <Tile icon="sparkles" label="Queda en la bolsa" value={remaining != null ? formatEur(remaining) : "—"} tone="ok" />
        <Tile icon="referrals" label="Creadores dentro" value={accepted.length} hint={`${pendingProps.length} propuestas · máx. ${c.max_creators ?? "sin límite"}`} />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-[1.25fr_1fr]">
        <div className="space-y-6">
          <Panel>
            <SectionTitle icon="referrals" aside={`${apps?.length ?? 0} propuestas`}>Creadores y precios</SectionTitle>
            <p className="mb-3 text-xs text-white/55">Cada creador propone su precio por vídeo. Tú decides: aceptar, contraoferta o rechazar. De cada euro que pagas, el {platformPct} % es de Viralizamos y el resto va al creador; sale de la bolsa solo cuando apruebas un vídeo.</p>
            {apps?.length ? (
              <ul className="divide-y divide-white/10">
                {apps.map((a) => {
                  const x = cr(a.creator_id);
                  const main = primaryAccount((accounts ?? []).filter((acc) => acc.creator_id === a.creator_id));
                  const price = a.agreed_cents ?? (a.status === "countered" ? a.counter_cents : a.proposed_cents) ?? 0;
                  const sp = split(price, creatorPct, platformPct);
                  const as = APPLICATION_STATUS[a.status];
                  return (
                    <li key={a.id} className="py-3 text-sm">
                      <div className="flex items-center gap-3">
                        {x?.avatar_url ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={x.avatar_url} alt="" className="h-9 w-9 rounded-full object-cover" />
                        ) : (
                          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-brand/20 text-xs font-bold text-brand">{(x?.display_name ?? "C")[0]}</span>
                        )}
                        <div className="min-w-0 flex-1">
                          <p className="font-medium">{x?.display_name ?? "Creador"} <span className={`ml-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${as.tone}`}>{as.label}</span></p>
                          <p className="truncate text-xs text-white/50">{main ? `@${main.handle} · ${formatNumber(main.median_views_30d)} views medias` : ""}{x?.niches?.length ? ` · ${x.niches.join(", ")}` : ""}{main?.url ? <> · <a href={main.url} target="_blank" rel="noreferrer" className="text-brand hover:underline">ver perfil</a></> : null}</p>
                        </div>
                      </div>
                      <div className="mt-2 grid gap-1 rounded-lg bg-white/[.03] px-3 py-2 text-xs sm:grid-cols-3">
                        <span className="text-white/60">Propone <strong className="text-white">{formatEur(a.proposed_cents)}</strong>{a.counter_cents != null ? <> · tu contraoferta <strong className="text-brand">{formatEur(a.counter_cents)}</strong></> : null}{a.agreed_cents != null ? <> · acordado <strong className="text-ok">{formatEur(a.agreed_cents)}</strong></> : null}</span>
                        <span className="text-white/60">Viralizamos ({platformPct} %): <strong className="text-white">{formatEur(sp.artist_fee_cents)}</strong></span>
                        <span className="text-white/60">Pagas por vídeo: <strong className="text-white">{formatEur(sp.artist_total_cents)}</strong></span>
                      </div>
                      {a.message && <p className="mt-1 text-xs text-white/50">«{a.message}»</p>}
                      {a.status === "accepted" && a.deadline_at && (() => { const overdue = new Date(a.deadline_at) < new Date() && !(videos ?? []).some((v) => v.application_id === a.id); return <p className={`mt-1 text-xs ${overdue ? "font-semibold text-danger" : "text-white/45"}`}>Plazo del primer vídeo: {new Date(a.deadline_at).toLocaleString("es-ES", { dateStyle: "short", timeStyle: "short" })}{overdue ? " · fuera de plazo" : ""}</p>; })()}
                      {(a.status === "removed" || a.status === "rejected") && a.counter_note && <p className="mt-1 text-xs text-danger">Motivo: {a.counter_note}</p>}
                      <div className="mt-2 space-y-2">
                        <ProposalDecision applicationId={a.id} status={a.status} proposedCents={a.proposed_cents} />
                        {a.status === "accepted" && <CreatorTools applicationId={a.id} overdue={!!a.deadline_at && new Date(a.deadline_at) < new Date() && !(videos ?? []).some((v) => v.application_id === a.id)} />}
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="text-sm text-white/50">{c.status === "pending_approval" ? "Cuando apruebes la campaña, los creadores empezarán a enviar propuestas." : "Todavía no hay propuestas."}</p>
            )}
          </Panel>

          <Panel>
            <SectionTitle icon="videos" aside={`${videos?.length ?? 0} vídeos`}>Vídeos</SectionTitle>
            {videos?.length ? (
              <ul className="divide-y divide-white/10">
                {videos.map((v) => {
                  const vs = VIDEO_STATUS[v.status];
                  const app = apps?.find((a) => a.id === v.application_id);
                  const price = v.price_cents ?? app?.agreed_cents ?? 0;
                  const sp = split(price, Number(v.creator_pct ?? creatorPct), Number(v.platform_pct ?? platformPct));
                  return (
                    <li key={v.id} className="py-3 text-sm">
                      <div className="flex flex-wrap items-center gap-2">
                        <Icon name="videos" size={16} className="text-white/40" />
                        <span className="font-medium">{cr(v.creator_id)?.display_name ?? "Creador"}</span>
                        <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${vs.tone}`}>{vs.label}</span>
                        <span className="text-xs text-white/45">{new Date(v.created_at).toLocaleString("es-ES")}</span>
                        {v.video_url && <a href={v.video_url} target="_blank" rel="noreferrer" className="text-xs text-brand hover:underline">Ver en TikTok ↗</a>}
                        {v.file_path && <span className="text-xs"><OrgFileLink path={v.file_path} label="Ver archivo" /></span>}
                      </div>
                      {v.caption && <p className="mt-1 text-xs text-white/55">«{v.caption}»</p>}
                      <p className="mt-1 text-xs text-white/50">Al aprobarlo pagas <strong className="text-white">{formatEur(sp.artist_total_cents)}</strong> ({formatEur(price)} al creador + {formatEur(sp.artist_fee_cents)} Viralizamos).{v.org_comment ? ` Tu comentario: ${v.org_comment}` : ""}</p>
                      {v.status !== "approved" && v.status !== "rejected" && <div className="mt-2"><VideoDecision videoId={v.id} status={v.status} /></div>}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="text-sm text-white/50">Aún no hay vídeos. Llegan cuando los creadores aceptados los suben.</p>
            )}
          </Panel>
        </div>

        <div className="space-y-6">
          <Panel>
            <SectionTitle icon="videos">Brief para los creadores</SectionTitle>
            <div className="flex gap-4">
              {c.cover_url && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={c.cover_url} alt="" className="h-24 w-24 shrink-0 rounded-xl object-cover" />
              )}
              <div className="min-w-0 flex-1 text-sm">
                {c.sound_url && <a href={c.sound_url} target="_blank" rel="noreferrer" className="mb-2 inline-flex items-center gap-1 text-brand hover:underline">🎵 Abrir el sound en TikTok</a>}
                <p className="whitespace-pre-wrap text-white/75">{c.brief || "Sin brief todavía."}</p>
                <p className="mt-2 text-xs text-white/45">{c.start_date ? `Del ${new Date(c.start_date).toLocaleDateString("es-ES")}` : ""}{c.end_date ? ` al ${new Date(c.end_date).toLocaleDateString("es-ES")}` : ""}</p>
              </div>
            </div>
          </Panel>
          <Panel>
            <SectionTitle icon="help">Cómo se reparte el dinero</SectionTitle>
            <MoneySplit priceCents={accepted[0]?.agreed_cents ?? c.suggested_min_cents ?? 5000} creatorPct={creatorPct} platformPct={platformPct} view="artist" />
          </Panel>
          <Panel>
            <SectionTitle icon="check">Tu decisión sobre la campaña</SectionTitle>
            <Decide campaignId={c.id} status={c.status} note={c.org_note ?? ""} />
          </Panel>
          <Link href="/app/artista/campanas" className="btn-ghost text-xs">← Todas las campañas</Link>
        </div>
      </div>
    </>
  );
}
