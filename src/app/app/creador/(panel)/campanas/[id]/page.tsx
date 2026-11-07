import Link from "next/link";
import { CampaignTypeBadge } from "@/components/app/campaign/CampaignTypeBadge";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { Notice, Panel, SectionTitle } from "@/components/app/creator/ui";
import { BudgetBar, CampaignCover } from "@/components/app/creator/CampaignCover";
import { VideoList } from "@/components/app/creator/VideoList";
import { Icon } from "@/components/app/icons";
import { requireRole } from "@/lib/auth";
import { getMyCreator } from "@/lib/creators";
import { cancellationReason, creatorFacingBudget, deliveryLabel, prizeReservedCents } from "@/lib/economics";
import { formatMoney, formatNumber } from "@/lib/pricing";
import { campaignPrizeInfo } from "@/lib/prize-data";
import { PrizeBoard } from "@/components/app/PrizeBoard";
import { platformInfo, platformLabel } from "@/lib/platforms";
import { CampaignLeaderboard } from "@/components/app/creator/Leaderboard";
import { campaignRanking, rankingOrNull } from "@/lib/ranking";
import { AVAILABILITY_LABEL, publishBlockText } from "@/lib/creator/rules";
import { creatorCampaignView } from "@/lib/creator/campaign";
import { Proposal } from "../ApplyButton";
import { VideoSubmit } from "../../videos/VideoSubmit";
import { LeaveButton } from "./LeaveButton";
import { BonusHint } from "@/components/app/creator/BonusHint";
import { getCampaignFlow } from "@/lib/campaign-settings";
import { formatDateEs, formatDateTimeEs } from "@/lib/dates";
import { SUSPENDED_TEXT } from "@/lib/creator/server";

export const metadata: Metadata = { title: "Campaña" };


export default async function CreatorCampaignPage({ params }: { params: Promise<{ id: string }> }) {
  const s = await requireRole("creator");
  const { id } = await params;
  // La ficha del creador (que el layout ya pide), los ajustes del flujo y la campaña salen a la vez; el ranking y la
  // bolsa de premios, en cuanto se sabe la campaña, sin esperar al resto de la ficha.
  const bundleP = getMyCreator(s.userId);
  const flowP = getCampaignFlow();
  // Ranking de la campaña: solo para quien participa (#102).
  // Bolsa de premios: la ve cualquier creador que vea la campaña (importes y ranking provisional). Si falla la lectura,
  // se dice en su panel en vez de ocultarla.
  const v = await creatorCampaignView(s.userId, id, bundleP, (camp, participant) => ({
    ranking: participant ? rankingOrNull(campaignRanking(camp.id)) : Promise.resolve([]),
    prizes: campaignPrizeInfo(camp).catch(() => "error" as const),
  }));
  if (!v || !v.extra) notFound();
  const { c, app } = v;
  const bundle = await bundleP;
  const net = creatorFacingBudget(c.budget_cents, Number(c.platform_pct));
  const [ranking, flow, prizes] = await Promise.all([v.extra.ranking, flowP, v.extra.prizes]);
  const rules = (c.rules ?? "").split("\n").map((r) => r.trim()).filter(Boolean);
  const paused = v.paused;
  // Terminada o cancelada según su estado (como el listado); si no, la pausa o la disponibilidad.
  const endedLabel = c.status === "finished" ? "Terminada" : c.status === "cancelled" ? "Cancelada" : null;
  const ended = !!endedLabel || v.availability === "terminada";
  const pill = endedLabel ? { label: endedLabel, tone: AVAILABILITY_LABEL.cerrada.tone } : paused ? { label: "En pausa", tone: AVAILABILITY_LABEL.cerrada.tone } : v.isIn && v.availability !== "terminada" && v.availability !== "cerrada" ? AVAILABILITY_LABEL.abierta : AVAILABILITY_LABEL[v.availability];
  // Por qué no puede subir: su perfil (no la campaña), la pausa o que la campaña ya no admite vídeos.
  const review = bundle?.creator?.review_status;
  const noUploadText = review === "suspended" ? SUSPENDED_TEXT
    : v.isIn && review !== "approved" ? "Tu perfil tiene que estar aprobado para subir vídeos."
    : paused && v.isIn ? "En pausa: podrás subir vídeos cuando se reanude; tu plazo se alarga lo que dure la pausa."
    : v.videos.length > 0 ? "Esta campaña ya no admite vídeos nuevos; aquí tienes los que enviaste." : null;
  const missingLink = !v.platforms.some((p) => p.linked);
  // La red de su propuesta; sin propuesta, la primera vinculada (la que Proposal elige de partida).
  const appPlatform = app?.platform ?? (v.platforms.find((p) => p.linked) ?? v.platforms[0])?.value ?? "tiktok";
  const cancelled = c.status === "cancelled" && (app?.status === "removed" || app?.status === "rejected");
  const cancelReason = cancelled ? cancellationReason(app?.counter_note) : null;

  return (
    <>
      <Link href="/app/creador/campanas" className="vz-text-btn mb-4 inline-flex items-center gap-1 text-xs text-subtle hover:text-white"><Icon name="arrow" size={14} className="rotate-180" /> Volver a campañas</Link>

      <div className="grid gap-0 overflow-hidden rounded-2xl border border-white/10 bg-surface lg:grid-cols-[minmax(0,440px)_1fr]">
        <CampaignCover image={c.cover_url} video={c.cover_video_url} className="aspect-[16/10] lg:aspect-[4/5] lg:max-h-[560px]" rounded="rounded-none" sizes="(min-width: 1024px) 440px, 100vw" />
        <div className="flex flex-col gap-4 p-6 sm:p-8">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${pill.tone}`}>{pill.label}</span>
            {v.platforms.map((p) => (
              <span key={p.value} className="inline-flex items-center gap-1 text-[11px] text-subtle" title={platformLabel(p.value)}>
                <Icon name={platformInfo(p.value)?.icon ?? "tiktok"} size={14} /> <span className="sr-only sm:not-sr-only">{platformLabel(p.value)}</span>
              </span>
            ))}
            <CampaignTypeBadge type={c.content_type} />
            {c.end_date && !endedLabel && <span className="text-[11px] text-dim">{ended ? "terminó el" : "hasta el"} {formatDateEs(c.end_date)}</span>}
          </div>
          <div>
            <h1 className="font-display text-2xl font-extrabold leading-tight sm:text-3xl">{c.name}</h1>
            <p className="mt-1 text-sm text-subtle">{[c.artist_name, c.song_title].filter(Boolean).join(" – ")}</p>
          </div>
          <div>
            {/* Sin el presupuesto en euros: el creador ve cuánto se ha completado la campaña (reunión del 06/11/2026). */}
            <p className="text-[11px] uppercase tracking-wide text-dim">Estado de la campaña</p>
            {net != null ? <div className="mt-2"><BudgetBar total={net} spent={v.spent} prizes={prizeReservedCents(c)} percentOnly /></div> : <p className="font-display text-xl font-extrabold">Abierta</p>}
            <p className="mt-1 text-[11px] text-dim">{v.creatorsIn} {v.creatorsIn === 1 ? "creador" : "creadores"} dentro{c.max_creators ? ` · máx. ${c.max_creators}` : ""} · plazo del primer vídeo: {deliveryLabel(c.delivery_days)} desde que te aceptan{c.max_videos_per_creator ? ` · máx. ${c.max_videos_per_creator} vídeo${c.max_videos_per_creator === 1 ? "" : "s"} por creador` : ""}</p>
          </div>
          <div className="mt-auto space-y-3">
            {cancelled ? null : v.availability === "cerrada" && !app && !paused ? (
              <p className="text-sm text-subtle">{v.reason ?? "Esta campaña ya no admite creadores."}</p>
            ) : (
              <Proposal campaignId={c.id} app={app ? { ...app, platform: app.platform } : null} canApply={v.canPropose} reason={v.reason} platforms={v.platforms} ranges={v.ranges} campaignStatus={c.status} cpm={v.cpm} />
            )}
            {/* Solo con la campaña viva (withdraw_application rechaza las terminadas y canceladas). */}
            {app && ["requested", "countered", "accepted"].includes(app.status) && ["approved", "active", "paused"].includes(c.status) && <LeaveButton campaignId={c.id} accepted={v.isIn} payOn={flow.pay_on} />}
            {/* Al cancelar la campaña los creadores quedan fuera con el motivo: no es una baja por algo que hicieran (#349). */}
            {cancelled ? (
              <Notice tone="warn" title="Campaña cancelada">{cancelReason ? `Motivo: ${cancelReason}` : "El artista o Ritmya han cancelado la campaña."}{v.videos.some((x) => x.status === "approved") ? " Tus vídeos aprobados se mantienen." : ""}</Notice>
            ) : (
              app?.status === "removed" && <Notice tone="danger" title="Te han dado de baja de esta campaña">{app.counter_note}</Notice>
            )}
          </div>
        </div>
      </div>

      {missingLink && !v.isIn && v.availability === "abierta" && (
        <div className="mt-6">
          <Notice tone="warn" title={`Para participar necesitas tu cuenta de ${v.platforms.map((p) => platformLabel(p.value)).join(" o ")} vinculada`} action={<Link href="/app/creador/cuentas-vinculadas" className="btn-secondary text-xs">Vincular cuenta</Link>}>
            Solo pagamos vídeos publicados en cuentas demostradas como tuyas: pon un código en tu bio y lo comprobamos. Tus views de esa cuenta también fijan tu rango de precio.
          </Notice>
        </div>
      )}
      {v.overdue && (
        <div className="mt-6"><Notice tone="danger" title="Estás fuera de plazo">Tenías hasta el {formatDateTimeEs(app!.deadline_at!)} para subir tu primer vídeo. Súbelo cuanto antes: el artista puede darte un aviso o darte de baja.</Notice></div>
      )}
      {!v.overdue && v.firstVideoDue && app?.deadline_at && (
        <div className="mt-6"><Notice tone="info" title={`Tienes hasta el ${formatDateTimeEs(app.deadline_at)} para subir tu primer vídeo`}>Cobras {formatMoney(app.agreed_cents)} por cada vídeo aprobado.</Notice></div>
      )}
      {!v.overdue && !v.firstVideoDue && v.firstVideoFrozen && (
        <div className="mt-6"><Notice tone="info" title="Tu plazo para el primer vídeo está congelado">{paused ? "La campaña está en pausa: el plazo no corre y se alarga lo que dure la pausa." : "Tu perfil tiene que estar aprobado para subir vídeos: mientras tanto el plazo no corre y, al aprobarlo, se alarga lo que haya estado parado."}</Notice></div>
      )}
      {/* Misma cuenta que submit_video: lo libre descuenta los borradores en revisión, los aprobados sin pagar y los bonus reservados (#354). */}
      {v.budgetShort && (
        <div className="mt-6"><Notice tone="warn" title="La bolsa de esta campaña está agotada">Lo que queda libre no cubre otro vídeo a tu precio. No puedes subir más borradores hasta que el artista amplíe la bolsa o se libere dinero.</Notice></div>
      )}

      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
        <div className="space-y-6">
          <Panel>
            <SectionTitle icon="videos">Qué tiene que tener tu vídeo</SectionTitle>
            <p className="whitespace-pre-wrap text-sm text-white/75">{c.brief || "El artista aún no ha publicado el brief."}</p>
            {(c.sound_url || c.material_url) && (
              <div className="mt-4 flex flex-wrap gap-2">
                {c.sound_url && <a href={c.sound_url} target="_blank" rel="noreferrer noopener" className="btn-secondary text-xs"><Icon name="external" size={14} /> Abrir el sound</a>}
                {c.material_url && <a href={c.material_url} target="_blank" rel="noreferrer noopener" className="btn-secondary text-xs"><Icon name="external" size={14} /> Material de la campaña</a>}
              </div>
            )}
          </Panel>

          {(v.isIn || v.videos.length > 0) && (
            <Panel>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <SectionTitle icon="upload">Tus vídeos en esta campaña</SectionTitle>
                {v.canUpload && !v.maxReached && !v.budgetShort && <VideoSubmit campaignId={c.id} userId={s.userId} platform={appPlatform} compact={v.videos.length > 0} />}
              </div>
              {v.isIn && v.maxReached && <p className="mb-3 text-xs text-subtle">Has llegado al máximo de vídeos de esta campaña.</p>}
              {!v.canUpload && noUploadText && <p className="mb-3 text-xs text-subtle">{noUploadText}</p>}
              <VideoList videos={v.videos} campaignId={c.id} userId={s.userId} platform={appPlatform} canResubmit={v.canUpload && !v.budgetShort} bonusDay={flow.bonus_day} startDate={c.start_date} publishBlock={publishBlockText(review)} />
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
              <li className="flex items-center justify-between py-2 text-white/70"><span>Redes</span><strong className="text-white">{v.platforms.map((p) => platformLabel(p.value)).join(", ")}</strong></li>
              <li className="flex items-center justify-between py-2 text-white/70"><span>Plazo del primer vídeo</span><strong className="text-white">{deliveryLabel(c.delivery_days)}</strong></li>
              {c.max_videos_per_creator != null && <li className="flex items-center justify-between py-2 text-white/70"><span>Máx. vídeos por creador</span><strong className="text-white">{c.max_videos_per_creator}</strong></li>}
              {c.end_date && <li className="flex items-center justify-between py-2 text-white/70"><span>Termina</span><strong className="text-white">{formatDateEs(c.end_date)}</strong></li>}
              {c.hashtags?.length ? <li className="flex items-center justify-between gap-3 py-2 text-white/70"><span>Hashtags obligatorios</span><strong className="text-right text-white">{c.hashtags.map((h) => `#${h}`).join(" ")}</strong></li> : null}
              {v.cpm && (
                <li className="py-2 text-white/70">
                  <div className="flex items-center justify-between gap-3"><span>Precio por CPM</span><strong className="text-white">{formatMoney(Math.round(v.cpm.cpmEur * 100))} / 1.000 views</strong></div>
                  <p className="mt-0.5 text-xs text-white/45">
                    {v.cpm.prices[appPlatform]?.cents && v.cpm.prices[appPlatform]?.median
                      ? `Con tu media de ${formatNumber(v.cpm.prices[appPlatform].median)} views cobras ${formatMoney(v.isIn && app?.agreed_cents ? app.agreed_cents : v.cpm.prices[appPlatform].cents)} por vídeo.`
                      : "El precio sale de tu media de views en tu cuenta vinculada: aún no la tenemos medida."}
                    {v.isIn && app?.agreed_cents ? ` Tu precio quedó fijado al aceptarte: ${formatMoney(app.agreed_cents)}.` : ""}
                  </p>
                </li>
              )}
              {/* Bonus por vídeo de campañas anteriores a la bolsa de premios: solo el que se fijó al aceptarle. */}
              {c.prize_pool_pct == null && v.isIn && <BonusHint target={app?.bonus_target_views ?? null} cents={app?.bonus_cents ?? null} bonusDay={flow.bonus_day} />}
            </ul>
          </Panel>
          {prizes && (
            <Panel>
              <SectionTitle icon="money">Bolsa de premios: top {prizes === "error" ? 3 : prizes.split.length || 3}</SectionTitle>
              {prizes === "error" ? <p className="text-sm text-subtle">No hemos podido cargar la bolsa de premios. Inténtalo de nuevo en unos minutos.</p> : <PrizeBoard info={prizes} meId={s.userId} limit={5} audience="creator" />}
            </Panel>
          )}
          <Panel>
            <SectionTitle icon="sparkles" aside="Puntos de esta campaña">Top creadores</SectionTitle>
            {v.participant && !ranking ? <p className="text-sm text-subtle">No hemos podido cargar el ranking. Inténtalo de nuevo en unos minutos.</p> : v.participant ? <CampaignLeaderboard rows={ranking ?? []} meId={s.userId} /> : <p className="text-sm text-subtle">El ranking de la campaña lo ven los creadores que participan en ella.</p>}
          </Panel>
        </div>
      </div>
    </>
  );
}
