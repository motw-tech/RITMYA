import Link from "next/link";
import { notFound } from "next/navigation";
import { Notice, Panel, SectionTitle, Tile } from "@/components/app/creator/ui";
import { CampaignCover } from "@/components/app/creator/CampaignCover";
import { Icon } from "@/components/app/icons";
import { requireRole } from "@/lib/auth";
import { getMyOrg } from "@/lib/orgs";
import { CAMPAIGN_STATUS } from "@/lib/org-types";
import { APPLICATION_STATUS, VIDEO_STATUS, deliveryLabel, split } from "@/lib/economics";
import { campaignSpend } from "@/lib/campaign-flow";
import { formatEur, formatNumber } from "@/lib/pricing";
import { primaryAccount } from "@/lib/creators";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { Decide } from "./Decide";
import { CreatorTools, OrgFileLink, ProposalDecision, VideoDecision } from "./Review";
import { MoneySplit } from "@/components/app/creator/MoneySplit";

type Tab = "propuestas" | "creadores" | "videos" | "dinero";
const TABS: { key: Tab; label: string; icon: "referrals" | "user" | "videos" | "money" }[] = [
  { key: "propuestas", label: "Propuestas", icon: "referrals" },
  { key: "creadores", label: "Creadores dentro", icon: "user" },
  { key: "videos", label: "Vídeos", icon: "videos" },
  { key: "dinero", label: "Dinero por creador", icon: "money" },
];

export default async function ArtistCampaignDetail({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ t?: string }> }) {
  const s = await requireRole("artist");
  const { id } = await params;
  const { t } = await searchParams;
  const bundle = await getMyOrg(s.userId);
  if (!bundle) notFound();
  const supabase = await createClient();
  const { data: c } = await supabase.from("campaigns").select("*").eq("id", id).eq("org_id", bundle.org.id).maybeSingle();
  if (!c) notFound();
  const [{ data: apps }, { data: videos }, spend] = await Promise.all([
    supabase.from("campaign_applications").select("*").eq("campaign_id", c.id).order("created_at"),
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
  const main = (uid: string) => primaryAccount((accounts ?? []).filter((acc) => acc.creator_id === uid));
  const st = CAMPAIGN_STATUS[c.status];
  const platformPct = Number(c.platform_pct);
  const creatorPct = Number(c.creator_pct);
  const all = apps ?? [];
  const pendingProps = all.filter((a) => a.status === "requested");
  const countered = all.filter((a) => a.status === "countered");
  const accepted = all.filter((a) => a.status === "accepted");
  const closedApps = all.filter((a) => ["rejected", "withdrawn", "removed"].includes(a.status));
  const vids = videos ?? [];
  const pendingVideos = vids.filter((v) => v.status === "submitted");
  const approvedVideos = vids.filter((v) => v.status === "approved");
  const remaining = c.budget_cents != null ? c.budget_cents - spend.spent_cents : null;
  const tab: Tab = (["propuestas", "creadores", "videos", "dinero"] as Tab[]).includes(t as Tab) ? (t as Tab) : pendingVideos.length && !pendingProps.length ? "videos" : "propuestas";
  const counts: Record<Tab, number> = { propuestas: pendingProps.length, creadores: accepted.length, videos: pendingVideos.length, dinero: 0 };
  const hasVideo = (appId: string) => vids.some((v) => v.application_id === appId);
  const isOverdue = (a: (typeof all)[number]) => !!a.deadline_at && new Date(a.deadline_at) < new Date() && !hasVideo(a.id);

  const Avatar = ({ uid, size = 36 }: { uid: string; size?: number }) => {
    const x = cr(uid);
    return x?.avatar_url ? (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={x.avatar_url} alt="" style={{ width: size, height: size }} className="shrink-0 rounded-full object-cover" />
    ) : (
      <span style={{ width: size, height: size }} className="flex shrink-0 items-center justify-center rounded-full bg-brand/20 text-xs font-bold text-brand">{(x?.display_name ?? "C")[0]}</span>
    );
  };
  const creatorLine = (uid: string) => {
    const m = main(uid);
    const x = cr(uid);
    return (
      <p className="truncate text-xs text-white/50">
        {m ? `@${m.handle} · ${formatNumber(m.median_views_30d)} views medias` : "sin cuenta"}
        {x?.niches?.length ? ` · ${x.niches.join(", ")}` : ""}
        {m?.url ? <> · <a href={m.url} target="_blank" rel="noreferrer" className="text-brand hover:underline">ver perfil</a></> : null}
      </p>
    );
  };

  return (
    <>
      <Link href="/app/artista/campanas" className="mb-4 inline-flex items-center gap-1 text-xs text-white/50 hover:text-white"><Icon name="arrow" size={14} className="rotate-180" /> Todas las campañas</Link>

      {/* Cabecera */}
      <div className="grid gap-0 overflow-hidden rounded-2xl border border-white/10 bg-surface lg:grid-cols-[minmax(0,300px)_1fr]">
        <CampaignCover image={c.cover_url} video={c.cover_video_url} className="aspect-[16/10] lg:aspect-[4/5] lg:max-h-[380px]" rounded="rounded-none" />
        <div className="flex flex-col gap-4 p-6">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${st.tone}`}>{st.label}</span>
            <span className="text-[11px] text-white/45">{c.start_date ? `del ${new Date(c.start_date).toLocaleDateString("es-ES")}` : ""}{c.end_date ? ` al ${new Date(c.end_date).toLocaleDateString("es-ES")}` : ""} · plazo del primer vídeo {deliveryLabel(c.delivery_days)}</span>
          </div>
          <div>
            <h1 className="font-display text-2xl font-extrabold leading-tight sm:text-3xl">{c.name}</h1>
            <p className="mt-1 text-sm text-white/55">{[c.artist_name, c.song_title].filter(Boolean).join(" – ")}</p>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <Tile icon="money" label="Bolsa" value={c.budget_cents != null ? formatEur(c.budget_cents) : "—"} hint="Lo que pagas en total" tone="brand" />
            <Tile icon="check" label="Gastado" value={formatEur(spend.spent_cents)} hint={`${approvedVideos.length} vídeo${approvedVideos.length !== 1 ? "s" : ""} aprobado${approvedVideos.length !== 1 ? "s" : ""}`} />
            <Tile icon="sparkles" label="Queda" value={remaining != null ? formatEur(remaining) : "—"} tone="ok" />
          </div>
          {c.status === "pending_approval" ? (
            <Notice tone="warn" title="Esta campaña espera tu aprobación">Revisa el brief, la bolsa y las fechas y apruébala en «Tu decisión» (abajo a la derecha). Hasta entonces los creadores no la ven.</Notice>
          ) : pendingProps.length || pendingVideos.length ? (
            <Notice tone="info" title={`Te toca: ${[pendingProps.length ? `${pendingProps.length} propuesta${pendingProps.length > 1 ? "s" : ""} de precio` : "", pendingVideos.length ? `${pendingVideos.length} vídeo${pendingVideos.length > 1 ? "s" : ""} por revisar` : ""].filter(Boolean).join(" y ")}`}>Usa las pestañas de abajo.</Notice>
          ) : (
            <p className="text-xs text-white/45">Nada pendiente ahora mismo. {accepted.length ? `${accepted.length} creador${accepted.length > 1 ? "es" : ""} dentro grabando.` : "Cuando los creadores propongan su precio, aparecerán en Propuestas."}</p>
          )}
        </div>
      </div>

      {/* Gestión */}
      <div className="mt-6 grid gap-6 lg:grid-cols-[1.35fr_1fr]">
        <Panel className="p-0! sm:p-0!">
          <div className="flex gap-1 overflow-x-auto border-b border-white/10 px-2 pt-2">
            {TABS.map((tb) => (
              <Link key={tb.key} href={`/app/artista/campanas/${c.id}?t=${tb.key}`} className={`flex shrink-0 items-center gap-1.5 rounded-t-lg px-3 py-2 text-xs font-semibold transition ${tab === tb.key ? "bg-white/[.06] text-white" : "text-white/50 hover:text-white"}`}>
                <Icon name={tb.icon} size={14} /> {tb.label}
                {counts[tb.key] > 0 && <span className={`rounded-full px-1.5 text-[10px] ${tb.key === "creadores" ? "bg-white/10 text-white/70" : "bg-brand text-white"}`}>{counts[tb.key]}</span>}
              </Link>
            ))}
          </div>
          <div className="p-5">
            {tab === "propuestas" && (
              <>
                <p className="mb-4 text-xs text-white/55">Cada creador propone su precio por vídeo. Acepta, haz contraoferta o rechaza. Al aceptar, ese precio vale para todos sus vídeos en esta campaña.</p>
                {pendingProps.length === 0 && countered.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-white/15 px-5 py-8 text-center text-sm text-white/50">
                    {c.status === "pending_approval" ? "Aprueba la campaña para que los creadores empiecen a proponer." : "No hay propuestas pendientes. Los creadores aprobados ven la campaña y te llegará un email con cada propuesta."}
                  </div>
                ) : (
                  <ul className="divide-y divide-white/10">
                    {[...pendingProps, ...countered].map((a) => {
                      const sp = split((a.status === "countered" ? a.counter_cents : a.proposed_cents) ?? 0, creatorPct, platformPct);
                      return (
                        <li key={a.id} className="py-4">
                          <div className="flex items-center gap-3">
                            <Avatar uid={a.creator_id} />
                            <div className="min-w-0 flex-1">
                              <p className="font-semibold">{cr(a.creator_id)?.display_name ?? "Creador"} {a.status === "countered" && <span className="ml-1 rounded-full bg-brand/15 px-2 py-0.5 text-[11px] font-semibold text-brand">Esperando su respuesta a tu contraoferta</span>}</p>
                              {creatorLine(a.creator_id)}
                            </div>
                            <div className="text-right">
                              <p className="font-display text-2xl font-extrabold">{formatEur(a.proposed_cents)}</p>
                              <p className="text-[11px] text-white/45">por vídeo{a.counter_cents ? ` · tu contraoferta ${formatEur(a.counter_cents)}` : ""}</p>
                            </div>
                          </div>
                          <p className="mt-2 rounded-lg bg-white/[.03] px-3 py-2 text-xs text-white/60">Si aceptas, cada vídeo te cuesta <strong className="text-white">{formatEur(sp.artist_total_cents)}</strong>: {formatEur(sp.price_cents)} al creador + {formatEur(sp.artist_fee_cents)} a Viralizamos.{a.message ? ` · «${a.message}»` : ""}</p>
                          <div className="mt-3"><ProposalDecision applicationId={a.id} status={a.status} proposedCents={a.proposed_cents} /></div>
                        </li>
                      );
                    })}
                  </ul>
                )}
                {closedApps.length > 0 && (
                  <details className="mt-4 text-xs text-white/50">
                    <summary className="cursor-pointer">Cerradas ({closedApps.length}): rechazadas, retiradas o dadas de baja</summary>
                    <ul className="mt-2 space-y-1">
                      {closedApps.map((a) => (
                        <li key={a.id}>{cr(a.creator_id)?.display_name ?? "Creador"} · <span className={APPLICATION_STATUS[a.status].tone.split(" ")[1]}>{APPLICATION_STATUS[a.status].label}</span>{a.counter_note ? ` · motivo: ${a.counter_note}` : ""}</li>
                      ))}
                    </ul>
                  </details>
                )}
              </>
            )}

            {tab === "creadores" && (
              accepted.length ? (
                <ul className="divide-y divide-white/10">
                  {accepted.map((a) => {
                    const mine = vids.filter((v) => v.application_id === a.id);
                    const overdue = isOverdue(a);
                    return (
                      <li key={a.id} className="py-4">
                        <div className="flex items-center gap-3">
                          <Avatar uid={a.creator_id} />
                          <div className="min-w-0 flex-1">
                            <p className="font-semibold">{cr(a.creator_id)?.display_name ?? "Creador"}</p>
                            {creatorLine(a.creator_id)}
                          </div>
                          <div className="text-right text-xs">
                            <p className="font-semibold text-white">{formatEur(a.agreed_cents)} / vídeo</p>
                            <p className="text-white/45">{mine.filter((v) => v.status === "approved").length} aprobados · {mine.filter((v) => v.status === "submitted").length} en revisión</p>
                          </div>
                        </div>
                        {a.deadline_at && (
                          <p className={`mt-2 text-xs ${overdue ? "font-semibold text-danger" : "text-white/45"}`}>
                            {overdue ? "⚠ Fuera de plazo: " : "Plazo del primer vídeo: "}{new Date(a.deadline_at).toLocaleString("es-ES", { dateStyle: "short", timeStyle: "short" })}{hasVideo(a.id) ? " · ya ha subido vídeo" : ""}
                          </p>
                        )}
                        <div className="mt-2"><CreatorTools applicationId={a.id} overdue={overdue} /></div>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <div className="rounded-xl border border-dashed border-white/15 px-5 py-8 text-center text-sm text-white/50">Todavía no hay creadores dentro. Acepta propuestas en la pestaña Propuestas.</div>
              )
            )}

            {tab === "videos" && (
              vids.length ? (
                <ul className="divide-y divide-white/10">
                  {[...pendingVideos, ...vids.filter((v) => v.status !== "submitted")].map((v) => {
                    const vs = VIDEO_STATUS[v.status];
                    const app = all.find((a) => a.id === v.application_id);
                    const price = v.price_cents ?? app?.agreed_cents ?? 0;
                    const sp = split(price, Number(v.creator_pct ?? creatorPct), Number(v.platform_pct ?? platformPct));
                    return (
                      <li key={v.id} className="py-4">
                        <div className="flex items-center gap-3">
                          <Avatar uid={v.creator_id} size={32} />
                          <div className="min-w-0 flex-1">
                            <p className="font-semibold">{cr(v.creator_id)?.display_name ?? "Creador"} <span className={`ml-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${vs.tone}`}>{vs.label}</span></p>
                            <p className="text-xs text-white/45">{new Date(v.created_at).toLocaleString("es-ES", { dateStyle: "short", timeStyle: "short" })}{v.caption ? ` · «${v.caption}»` : ""}</p>
                          </div>
                          <div className="flex shrink-0 gap-2 text-xs">
                            {v.video_url && <a href={v.video_url} target="_blank" rel="noreferrer" className="btn-secondary text-xs"><Icon name="tiktok" size={12} /> Ver en TikTok</a>}
                            {v.file_path && <span className="btn-secondary text-xs"><OrgFileLink path={v.file_path} label="Ver archivo" /></span>}
                          </div>
                        </div>
                        <p className="mt-2 text-xs text-white/55">{v.status === "approved" ? <>Pagado: <strong className="text-white">{formatEur(sp.artist_total_cents)}</strong> ({formatEur(price)} al creador + {formatEur(sp.artist_fee_cents)} Viralizamos)</> : <>Si lo apruebas pagas <strong className="text-white">{formatEur(sp.artist_total_cents)}</strong> ({formatEur(price)} al creador + {formatEur(sp.artist_fee_cents)} Viralizamos)</>}{v.org_comment ? ` · tu comentario: ${v.org_comment}` : ""}</p>
                        {(v.status === "submitted" || v.status === "changes_requested") && <div className="mt-3"><VideoDecision videoId={v.id} status={v.status} /></div>}
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <div className="rounded-xl border border-dashed border-white/15 px-5 py-8 text-center text-sm text-white/50">Aún no hay vídeos. Llegan cuando los creadores aceptados los suben; te avisamos por email.</div>
              )
            )}

            {tab === "dinero" && (
              <>
                <p className="mb-4 text-xs text-white/55">Lo que se ha ido a cada creador y lo que ha cobrado Viralizamos. Solo cuentan los vídeos aprobados.</p>
                {accepted.length || approvedVideos.length ? (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead className="text-left text-[11px] uppercase tracking-wide text-white/45">
                        <tr><th className="py-2">Creador</th><th className="text-right">€/vídeo</th><th className="text-right">Aprobados</th><th className="text-right">Al creador</th><th className="text-right">Viralizamos</th><th className="text-right">Total</th></tr>
                      </thead>
                      <tbody className="divide-y divide-white/10">
                        {[...new Set([...accepted.map((a) => a.creator_id), ...approvedVideos.map((v) => v.creator_id)])].map((uid) => {
                          const app = all.find((a) => a.creator_id === uid && a.status === "accepted") ?? all.find((a) => a.creator_id === uid);
                          const mine = approvedVideos.filter((v) => v.creator_id === uid);
                          const toCreator = mine.reduce((x, v) => x + (v.price_cents ?? 0), 0);
                          const total = mine.reduce((x, v) => x + split(v.price_cents ?? 0, Number(v.creator_pct ?? creatorPct), Number(v.platform_pct ?? platformPct)).artist_total_cents, 0);
                          return (
                            <tr key={uid}>
                              <td className="py-2 font-medium">{cr(uid)?.display_name ?? "Creador"}</td>
                              <td className="text-right">{formatEur(app?.agreed_cents ?? null)}</td>
                              <td className="text-right">{mine.length}</td>
                              <td className="text-right text-ok">{formatEur(toCreator)}</td>
                              <td className="text-right text-brand">{formatEur(total - toCreator)}</td>
                              <td className="text-right font-semibold">{formatEur(total)}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                      <tfoot className="border-t border-white/20 text-sm font-semibold">
                        <tr>
                          <td className="py-2">Total</td><td /><td className="text-right">{approvedVideos.length}</td>
                          <td className="text-right text-ok">{formatEur(approvedVideos.reduce((x, v) => x + (v.price_cents ?? 0), 0))}</td>
                          <td className="text-right text-brand">{formatEur(spend.spent_cents - approvedVideos.reduce((x, v) => x + (v.price_cents ?? 0), 0))}</td>
                          <td className="text-right">{formatEur(spend.spent_cents)}</td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                ) : (
                  <div className="rounded-xl border border-dashed border-white/15 px-5 py-8 text-center text-sm text-white/50">Todavía no se ha gastado nada. Cada vídeo que apruebes aparecerá aquí con su desglose.</div>
                )}
                <div className="mt-4"><MoneySplit priceCents={accepted[0]?.agreed_cents ?? c.suggested_min_cents ?? 5000} creatorPct={creatorPct} platformPct={platformPct} view="artist" /></div>
              </>
            )}
          </div>
        </Panel>

        <div className="space-y-6">
          <Panel>
            <SectionTitle icon="videos">Brief para los creadores</SectionTitle>
            <p className="whitespace-pre-wrap text-sm text-white/75">{c.brief || "Sin brief todavía."}</p>
            {(c.sound_url || c.material_url) && (
              <div className="mt-3 flex flex-wrap gap-2">
                {c.sound_url && <a href={c.sound_url} target="_blank" rel="noreferrer" className="btn-secondary text-xs"><Icon name="tiktok" size={12} /> Sound</a>}
                {c.material_url && <a href={c.material_url} target="_blank" rel="noreferrer" className="btn-secondary text-xs"><Icon name="external" size={12} /> Material</a>}
              </div>
            )}
            {c.rules && (
              <ul className="mt-3 space-y-1 text-xs text-white/60">
                {c.rules.split("\n").filter((r) => r.trim()).map((r, i) => <li key={i} className="flex gap-2"><Icon name="check" size={12} className="mt-0.5 shrink-0 text-brand" />{r}</li>)}
              </ul>
            )}
          </Panel>
          <Panel>
            <SectionTitle icon="check">Tu decisión sobre la campaña</SectionTitle>
            <Decide campaignId={c.id} status={c.status} note={c.org_note ?? ""} />
          </Panel>
        </div>
      </div>
    </>
  );
}
