import { LinkifiedText } from "@/components/app/LinkifiedText";
import Link from "next/link";
import { createAdminClient } from "@/lib/supabase/admin";
import { Banner, EmptyState, Notice, Panel, SectionTitle, Tile } from "@/components/app/creator/ui";
import { VideoList } from "@/components/app/creator/VideoList";
import { requireRole } from "@/lib/auth";
import { formatMoney, formatNumber } from "@/lib/pricing";
import { platformLabel } from "@/lib/platforms";
import { soundFor } from "@/lib/campaign-form";
import { countsForMax, maxVideosFor, publishBlockText, reservationLeft, uploadState } from "@/lib/creator/rules";
import { availabilityOf } from "@/lib/creator/campaign";
import { creatorReview, SUSPENDED_TEXT } from "@/lib/creator/server";
import { getVideoTotals } from "@/lib/money";
import { createClient } from "@/lib/supabase/server";
import type { Campaign, CampaignApplication, CampaignVideo } from "@/lib/database.types";
import { VideoSubmit } from "./VideoSubmit";
import { getCampaignFlow, type CampaignFlowSettings } from "@/lib/campaign-settings";
import { toCreatorView } from "@/lib/economics";
import { BoostCodeForm } from "../mis-campanas/BoostCodeForm";

// La verificación del enlace publicado sigue después de responder (after) y puede tardar.
export const maxDuration = 120;

export const metadata = { title: "Mis vídeos" };

/**
 * Todos los vídeos del creador, agrupados por campaña (#107): «En curso» (puede subir más) y «Anteriores» (solo
 * lectura: campañas pausadas, terminadas o que dejó). Las cifras salen de la misma fuente que Inicio (#108).
 * Subir sigue la misma regla que la ficha de campaña y submit_video (D1-4): fecha de fin y bolsa libre incluidas.
 */
export default async function CreatorVideos() {
  const s = await requireRole("creator");
  const supabase = await createClient();
  const [{ data: apps }, { data: videos }, totals, flow, review] = await Promise.all([
    supabase.from("campaign_applications").select("*").eq("creator_id", s.userId),
    supabase.from("campaign_videos").select("*").eq("creator_id", s.userId).order("created_at", { ascending: false }),
    getVideoTotals(s.userId),
    getCampaignFlow(),
    creatorReview(s.userId),
  ]);
  const ids = [...new Set([...(apps ?? []).filter((a) => a.status === "accepted").map((a) => a.campaign_id), ...(videos ?? []).map((v) => v.campaign_id)])];
  const { data: campaigns } = ids.length ? await createAdminClient().rpc("creator_campaigns_for", { p_creator: s.userId }).in("id", ids) : { data: [] as Campaign[] };
  // Importes sin el sobreprecio de Ritmya: lo que ve y cobra el creador.
  const creatorApps = (apps ?? []).map((a) => toCreatorView(a));
  const appOf = (id: string) => creatorApps.find((a) => a.campaign_id === id) ?? null;
  // Para comprobar la bolsa, la propuesta tal como la guarda la base de datos (con su sobreprecio), como la ficha.
  const rawAppOf = (id: string) => (apps ?? []).find((a) => a.campaign_id === id) ?? null;
  // Propuestas enviadas o con contraoferta, para no decir solo «no estás en ninguna campaña» (#438).
  const waiting = (apps ?? []).filter((a) => a.status === "requested" || a.status === "countered").length;
  const videosOf = (id: string) => (videos ?? []).filter((v) => v.campaign_id === id);
  const running = (campaigns ?? []).filter((c) => (c.status === "active" || c.status === "approved") && appOf(c.id)?.status === "accepted");
  // Las pausadas en las que sigue dentro también salen aunque aún no tenga vídeos: podrá subir cuando se reanude.
  const past = (campaigns ?? []).filter((c) => !running.includes(c) && (videosOf(c.id).length > 0 || (c.status === "paused" && appOf(c.id)?.status === "accepted")));
  const avail = await availabilityOf(running);
  const uploadOf = (c: Campaign) => {
    const a = avail.get(c.id);
    const live = reservationLeft(rawAppOf(c.id), videosOf(c.id));
    return { ...uploadState(c, a?.availability ?? "cerrada", a?.free ?? null, rawAppOf(c.id), review?.review_status === "approved", live), orgPaused: !!a?.orgPaused };
  };
  // Sin el perfil aprobado tampoco puede pegar el enlace de la publicación (submit_publication).
  const publishBlock = publishBlockText(review?.review_status);
  // Si no puede subir por su perfil, se lo decimos a él; no es cosa de la campaña.
  const profileBlock = review?.review_status === "suspended" ? SUSPENDED_TEXT : review?.review_status !== "approved" ? "Tu perfil tiene que estar aprobado para enviar vídeos." : undefined;
  const inReview = (videos ?? []).filter((v) => v.status === "submitted").length;
  const changes = (videos ?? []).filter((v) => v.status === "changes_requested").length;
  const boosts = (videos ?? []).filter((v) => v.boost_requested_at && !v.boost_code);

  return (
    <>
      <Banner icon="videos" title="Mis" highlight="vídeos" />
      <div className="grid gap-3 sm:grid-cols-3">
        <Tile icon="campaigns" label="Campañas en curso" value={running.length} hint={past.length ? `${past.length} anteriores` : undefined} />
        <Tile icon="check" label="Vídeos aprobados" value={totals.videos} hint={`${inReview} en revisión${changes ? ` · ${changes} con cambios pedidos` : ""}`} tone="ok" />
        <Tile icon="money" label="Ganado con vídeos" value={formatMoney(totals.cents)} hint={`${totals.paid} ${totals.paid === 1 ? "vídeo abonado" : "vídeos abonados"} a tu saldo en todas tus campañas`} tone="brand" />
      </div>
      {/* Boost code que el artista ha pedido y aún no ha enviado (especificación de RITMYA). */}
      {boosts.length > 0 && (
        <ul className="mt-6 space-y-3">
          {boosts.map((v) => {
            const c = (campaigns ?? []).find((x) => x.id === v.campaign_id);
            return <li key={v.id}><BoostCodeForm web videoId={v.id} artist={c?.artist_name || "El artista"} campaign={c?.name ?? "Campaña"} readOnly={!!s.viewingAs} /></li>;
          })}
        </ul>
      )}

      {running.length ? (
        <section className="mt-6 space-y-6" aria-labelledby="en-curso">
          <h2 id="en-curso" className="text-sm font-semibold">En curso</h2>
          {running.map((c) => (
            <CampaignVideos key={c.id} c={c} app={appOf(c.id)!} videos={videosOf(c.id)} userId={s.userId} flow={flow} editable upload={uploadOf(c)} profileBlock={profileBlock} publishBlock={publishBlock} />
          ))}
        </section>
      ) : !past.length ? (
        <div className="mt-6">
          <EmptyState icon="videos" title="Aún no estás dentro de ninguna campaña" text={waiting ? `Tienes ${waiting} propuesta${waiting === 1 ? "" : "s"} esperando respuesta del artista. Cuando te acepte, aquí podrás subir tus vídeos y seguir su aprobación.` : "Cuando el artista acepte tu propuesta de precio, aquí podrás subir tus vídeos y seguir su aprobación."} action={<Link href="/app/creador/campanas" className="btn-primary">Ver campañas</Link>} />
        </div>
      ) : (
        <div className="mt-6">
          <Notice tone="info" title="Ahora mismo no estás en ninguna campaña en marcha" action={<Link href="/app/creador/campanas" className="btn-secondary text-xs">Ver campañas</Link>}>Abajo tienes los vídeos de tus campañas anteriores.</Notice>
        </div>
      )}

      {past.length > 0 && (
        <section className="mt-8 space-y-6" aria-labelledby="anteriores">
          <h2 id="anteriores" className="text-sm font-semibold">Anteriores</h2>
          {past.map((c) => (
            <CampaignVideos key={c.id} c={c} app={appOf(c.id)} videos={videosOf(c.id)} userId={s.userId} flow={flow} editable={false} publishBlock={publishBlock} />
          ))}
        </section>
      )}
    </>
  );
}

const CLOSED: Record<string, string> = { paused: "En pausa", finished: "Terminada", cancelled: "Cancelada" };

function CampaignVideos({ c, app, videos, userId, flow, editable, upload, profileBlock, publishBlock }: { c: Campaign; app: (CampaignApplication & { net_cents: number | null }) | null; videos: CampaignVideo[]; userId: string; flow: CampaignFlowSettings; editable: boolean; upload?: { canUpload: boolean; budgetShort: boolean; orgPaused?: boolean }; profileBlock?: string; publishBlock?: string | null }) {
  const platform = app?.platform ?? "tiktok";
  const used = videos.filter((v) => countsForMax(v.status)).length;
  const max = maxVideosFor(c.max_videos_per_creator, app);
  const maxReached = max != null && used >= max;
  // El sonido de su formato, si la campaña tiene uno propio para él (29/12/2026).
  const sound = soundFor(c, app?.format);
  const state = !editable ? (CLOSED[c.status] ?? (app?.status === "accepted" ? "Cerrada" : "Ya no participas")) : null;
  // Puede subir (borrador nuevo o nueva versión): campaña sin terminar, perfil aprobado y bolsa que cubra su precio.
  const canSubmit = editable && !!upload?.canUpload && !upload.budgetShort;
  return (
    <Panel>
      <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
        <div>
          <SectionTitle icon="campaigns" aside={state ?? undefined}>
            <Link href={`/app/creador/campanas/${c.id}`} className="hover:text-brand">{c.name}</Link>
          </SectionTitle>
          <p className="text-xs text-subtle">
            {[c.artist_name, c.song_title].filter(Boolean).join(" – ")} · {platformLabel(platform)}
            {app?.agreed_cents ? (app.net_cents != null && app.net_cents < app.agreed_cents ? <> · tu precio <strong className="text-ok">{formatMoney(app.agreed_cents)}</strong> por vídeo publicado <span className="text-[11px]">(recibirás {formatMoney(app.net_cents)})</span></> : <> · cobras <strong className="text-ok">{formatMoney(app.agreed_cents)}</strong> por vídeo publicado</>) : null}
            {sound ? <> · <a href={sound} target="_blank" rel="noreferrer noopener" className="text-brand hover:underline">sound</a></> : null}
            {max != null ? ` · ${used} de ${max} vídeos` : ""}
          </p>
          {editable && app?.bonus_target_views && app.bonus_cents ? (
            <p className="text-xs text-subtle">Bonus: <strong className="text-brand">+{formatMoney(app.bonus_cents)}</strong> por cada vídeo que llegue a {formatNumber(app.bonus_target_views)} views a los {flow.bonus_day} días ({Number(app.bonus_multiplier ?? 2).toLocaleString("es-ES")}× tu mediana) y siga publicado.</p>
          ) : null}
        </div>
        {canSubmit && !maxReached && <VideoSubmit campaignId={c.id} userId={userId} platform={platform} compact={videos.length > 0} />}
      </div>
      {canSubmit && maxReached && <p className="mb-3 text-xs text-subtle">Has llegado al máximo de vídeos de esta campaña.</p>}
      {editable && !upload?.canUpload && <p className="mb-3 text-xs text-subtle">{profileBlock ?? (upload?.orgPaused ? "En pausa: podrás enviar vídeos cuando se reanude; tu plazo se alarga lo que dure la pausa." : "Esta campaña ya no admite vídeos nuevos; aquí tienes los que enviaste.")}</p>}
      {!editable && c.status === "paused" && app?.status === "accepted" && <p className="mb-3 text-xs text-subtle">En pausa: podrás enviar vídeos cuando se reanude; tu plazo se alarga lo que dure la pausa.</p>}
      {editable && upload?.canUpload && upload.budgetShort && <p className="mb-3 text-xs text-subtle">El presupuesto de esta campaña está agotado: lo que queda libre no cubre otro vídeo a tu precio. No puedes enviar más vídeos hasta que el artista amplíe el presupuesto o se libere dinero.</p>}
      {editable && c.brief && <p className="mb-3 whitespace-pre-wrap rounded-lg bg-foreground/[0.03] p-3 text-xs text-foreground/80"><LinkifiedText text={c.brief} /></p>}
      {videos.length > 0 && <VideoList fee={app ? { markupPct: app.markup_pct, feePct: app.creator_fee_pct } : null} videos={videos} campaignId={c.id} userId={userId} platform={platform} canResubmit={canSubmit} showCaption bonusDay={flow.bonus_day} startDate={c.start_date} publishBlock={publishBlock} />}
    </Panel>
  );
}
