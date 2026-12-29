import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { Notice } from "@/components/app/creator/ui";
import { VideoList } from "@/components/app/creator/VideoList";
import { Icon } from "@/components/app/icons";
import { requireRole } from "@/lib/auth";
import { getMyCreator } from "@/lib/creators";
import { campaignBar, cancellationReason, creatorFacingBudget, deliveryLabel, prizeReservedCents } from "@/lib/economics";
import { formatMoney } from "@/lib/pricing";
import { campaignFormats, FORMAT_INFO, formatRangesText, isFormat } from "@/lib/campaign-formats";
import { targetProblem, targetText } from "@/lib/campaign-target";
import { parseFormatBriefs, tagsText } from "@/lib/campaign-form";
import { anonymizePrizeInfo, campaignPrizeInfo } from "@/lib/prize-data";
import { platformLabel } from "@/lib/platforms";
import { AVAILABILITY_LABEL, publishBlockText } from "@/lib/creator/rules";
import { creatorCampaignView, campaignPctsFor } from "@/lib/creator/campaign";
import { getCommissions } from "@/lib/config";
import { Proposal } from "../ApplyButton";
import { VideoSubmit } from "../../videos/VideoSubmit";
import { LeaveButton } from "./LeaveButton";
import { BonusHint } from "@/components/app/creator/BonusHint";
import { getCampaignFlow } from "@/lib/campaign-settings";
import { formatDateEs, formatDateTimeEs } from "@/lib/dates";
import { isAppRequest } from "@/lib/in-app";
import { ReportButton } from "@/components/app/ReportButton";
import { SUSPENDED_TEXT } from "@/lib/creator/server";
import { LinkifiedText } from "@/components/app/LinkifiedText";
import { AppCover, daysLeftText } from "../AppCampaigns";
import { AppFormatProvider, FormatButtons, FormatSound, Requirements } from "./AppFormat";
import { ChangeFormat } from "./ChangeFormat";
import { videoDue } from "@/lib/campaign-rules";
import { AppPrizePool } from "@/components/app/creator/AppPrizePool";
import { FormatIcon } from "@/components/app/FormatIcon";
import { counterDeadline } from "@/lib/campaign-flow-limits";
import { createAdminClient } from "@/lib/supabase/admin";
import { COLLAB_STAGES, isCollabStage, isCollabType, STAGE_LABEL, stageClock } from "@/lib/collab";
import { CollabSteps, type CollabStepView } from "./CollabSteps";

export const metadata: Metadata = { title: "Campaña" };


export default async function CreatorCampaignPage({ params }: { params: Promise<{ id: string }> }) {
  const s = await requireRole("creator");
  const { id } = await params;
  // La ficha del creador (que el layout ya pide), los ajustes del flujo y la campaña salen a la vez; el ranking y la
  // bolsa de premios, en cuanto se sabe la campaña, sin esperar al resto de la ficha.
  const bundleP = getMyCreator(s.userId);
  const flowP = getCampaignFlow();
  // Bolsa de premios: la ve cualquier creador que vea la campaña (importes y ranking provisional). Si falla la lectura,
  // se dice en su panel en vez de ocultarla.
  const v = await creatorCampaignView(s.userId, id, bundleP, (camp) => ({
    // Anónima para los creadores (reunión del 07/11/2026): cada uno ve solo su puesto, el resto con asteriscos.
    prizes: campaignPrizeInfo(camp).then((info) => info && anonymizePrizeInfo(info, s.userId)).catch(() => "error" as const),
  }));
  if (!v || !v.extra) notFound();
  const { c, app } = v;
  const bundle = await bundleP;
  const net = creatorFacingBudget(c.budget_cents, Number(c.platform_pct));
  const [flow, prizes, commissions, pcts, inApp] = await Promise.all([flowP, v.extra.prizes, getCommissions(), campaignPctsFor([c]), isAppRequest()]);
  // Barra con el total que puso el artista: premios desde el inicio y lo usado en vídeos (docs/precios-y-comisiones.md).
  const prizesNet = prizeReservedCents(c);
  const bar = campaignBar(c.budget_cents, prizesNet, Math.max(0, v.spent - prizesNet), pcts.get(c.id) ?? 20);
  // Sin la condición fija que el asistente del artista guarda en rules («Vídeo de mínimo 15 segundos»): ya va en la lista.
  const rules = (c.rules ?? "").split("\n").map((r) => r.trim()).filter((r) => r && r.replace(/\.$/, "").toLowerCase() !== "vídeo de mínimo 15 segundos");
  const paused = v.paused;
  // Terminada o cancelada según su estado (como el listado); si no, la pausa o la disponibilidad.
  const endedLabel = c.status === "finished" ? "Terminada" : c.status === "cancelled" ? "Cancelada" : null;
  const ended = !!endedLabel || v.availability === "terminada";
  const pill = endedLabel ? { label: endedLabel, tone: AVAILABILITY_LABEL.cerrada.tone } : paused ? { label: "En pausa", tone: AVAILABILITY_LABEL.cerrada.tone } : v.isIn && v.availability !== "terminada" && v.availability !== "cerrada" ? AVAILABILITY_LABEL.abierta : AVAILABILITY_LABEL[v.availability];
  // Por qué no puede subir: su perfil (no la campaña), la pausa o que la campaña ya no admite vídeos.
  const review = bundle?.creator?.review_status;
  const noUploadText = review === "suspended" ? SUSPENDED_TEXT
    : v.isIn && review !== "approved" ? "Tu perfil tiene que estar aprobado para enviar vídeos."
    : paused && v.isIn ? "En pausa: podrás enviar vídeos cuando se reanude; tu plazo se alarga lo que dure la pausa."
    : v.videos.length > 0 ? "Esta campaña ya no admite vídeos nuevos; aquí tienes los que enviaste." : null;
  const missingLink = !v.platforms.some((p) => p.linked);
  // La red de su propuesta; sin propuesta, la primera vinculada (la que Proposal elige de partida).
  const appPlatform = app?.platform ?? (v.platforms.find((p) => p.linked) ?? v.platforms[0])?.value ?? "tiktok";
  const cancelled = c.status === "cancelled" && (app?.status === "removed" || app?.status === "rejected");
  const cancelReason = cancelled ? cancellationReason(app?.counter_note) : null;
  // Quién puede participar (especificación de RITMYA): si no encaja y aún no tiene propuesta, no puede proponer.
  const notForYou = app ? null : targetProblem(c, bundle?.creator ?? {});
  const forWho = targetText(c);
  const byFormat = parseFormatBriefs(c.format_briefs);
  // Bloque 6b: colaboración directa con pasos (guion → borrador → publicar). El enlace solo se pega en «Publicar».
  const collabType = c.kind === "macro" && isCollabType(c.collab_type) ? c.collab_type : null;
  const collabStage = collabType && app?.status === "accepted" && isCollabStage(app.collab_stage) ? app.collab_stage : null;
  const collabSteps: CollabStepView[] = collabStage && app
    ? (((await createAdminClient().from("collab_steps").select("id, kind, body, status, org_comment, created_at, piece").eq("application_id", app.id).order("created_at", { ascending: false })).data ?? []) as CollabStepView[])
    : [];
  const beforePublish = !!collabStage && collabStage !== "publish";

  const proposal = cancelled ? null : notForYou ? (
    <p className="vz-app-card px-5 py-5 text-center text-[15px] text-muted">{notForYou}</p>
  ) : v.availability === "cerrada" && !app && !paused ? (
    <p className="vz-app-card px-5 py-5 text-center text-[15px] text-muted">{v.reason ?? "Esta campaña ya no admite creadores."}</p>
  ) : (
    <Proposal variant="app" campaignId={c.id} app={app ? { ...app, platform: app.platform } : null} canApply={v.canPropose} reason={v.reason} platforms={v.platforms} ranges={v.ranges} campaignStatus={c.status} cpm={v.cpm ? { prices: v.cpm.prices } : null} feePct={commissions.creator_fee_pct} formats={v.formats} startAtSuggested={!inApp} blockBelowRange={flow.block_below_range} counterDeadline={app?.status === "countered" && c.kind !== "macro" ? counterDeadline(app.decided_at, flow.counter_hours) : null} />
  );
  // Solo con la campaña viva (withdraw_application rechaza las terminadas y canceladas).
  const leave = app && ["requested", "countered", "accepted"].includes(app.status) && ["approved", "active", "paused"].includes(c.status) ? <LeaveButton campaignId={c.id} accepted={v.isIn} payOn={flow.pay_on} /> : null;
  // Al cancelar la campaña los creadores quedan fuera con el motivo: no es una baja por algo que hicieran (#349).
  const outNotice = cancelled ? (
    <Notice tone="warn" title="Campaña cancelada">{cancelReason ? `Motivo: ${cancelReason}` : "El artista o Ritmya han cancelado la campaña."}{v.videos.some((x) => x.status === "approved") ? " Tus vídeos aprobados se mantienen." : ""}</Notice>
  ) : (
    app?.status === "removed" && <Notice tone="danger" title="Te han dado de baja de esta campaña">{app.counter_note}</Notice>
  );

  // Web y app con el mismo diseño (especificación de RITMYA, fase 2; web desde el 26/11/2026): una línea con formatos,
  // días y %; portada, título, el sonido y los botones de formato; tu precio; la banda de la bolsa; requisitos; tus
  // vídeos y la bolsa de premios. En la web, en dos columnas: requisitos y bolsa a la derecha.
  const list = v.formats?.list ?? campaignFormats(c);
  const daysLeft = c.end_date && !ended ? daysUntil(c.end_date) : null;
  const prizeInfo = prizes && prizes !== "error" ? prizes : null;
  const firstPrize = prizeInfo?.amounts[0] ?? 0;
  const tags = c.hashtags?.length ? `${c.hashtags.some((h) => h.startsWith("@")) ? (c.hashtags.every((h) => h.startsWith("@")) ? "Menciones obligatorias" : "Hashtags y menciones obligatorias") : "Hashtags obligatorios"}: ${tagsText(c.hashtags)}` : null;
  const requirements = (
    <Requirements
      brief={c.brief ? <LinkifiedText text={c.brief} /> : null}
      emptyBrief="El artista aún no ha publicado el brief."
      materialUrl={c.material_url}
      byFormat={byFormat}
      videoItem="Vídeo de mínimo 15 segundos, con tu cara"
      photoItem="Publicación de fotos en TikTok (no un vídeo)"
      items={[
        ...(forWho ? [`Pueden participar: ${forWho}`] : []),
        ...(v.platforms.length ? [`Redes: ${v.platforms.map((p) => platformLabel(p.value)).join(", ")}`] : []),
        `${v.creatorsIn} ${v.creatorsIn === 1 ? "creador" : "creadores"} dentro${c.max_creators ? ` · máx. ${c.max_creators}` : ""}`,
        // Terminada antes de su fecha de fin: el día en que se cerró, no un «Terminó el» en el futuro.
        ...(c.end_date && c.status !== "cancelled" ? [`${ended ? "Terminó" : "Termina"} el ${formatDateEs(c.status === "finished" && c.finished_at && c.finished_at.slice(0, 10) < c.end_date ? c.finished_at : c.end_date)}`] : []),
        `${deliveryLabel(c.delivery_days)} para publicar desde que te aceptan`,
        "Sound oficial de la campaña, sin cortar ni acelerar",
        ...(tags ? [tags] : []),
        ...rules.map((r, i) => <LinkifiedText key={i} text={r} />),
        "Publicado al menos 30 días",
      ]}
    />
  );
  // Bonus por vídeo de las campañas anteriores a la bolsa de premios: solo el que se fijó al aceptarle.
  const bonus = c.prize_pool_pct == null && v.isIn && app?.bonus_target_views && app?.bonus_cents ? (
    <ul className="vz-app-card px-4 py-1"><BonusHint target={app.bonus_target_views} cents={app.bonus_cents} bonusDay={flow.bonus_day} /></ul>
  ) : null;
  const prizePool = prizeInfo ? <AppPrizePool info={prizeInfo} meId={s.userId} /> : prizes === "error" ? <p className="vz-app-card px-4 py-4 text-sm text-muted">No hemos podido cargar la bolsa de premios. Inténtalo de nuevo en unos minutos.</p> : null;
  return (
    <AppFormatProvider key={app?.format ?? ""} list={list} initial={isFormat(app?.format) ? app.format : null}>
      <div className="vz-head vz-web-only">
        <Link href="/app/creador/campanas" className="inline-flex min-h-11 items-center gap-1.5 text-[15px] font-bold"><Icon name="chevron" size={18} className="rotate-90" /> Volver a campañas</Link>
      </div>
      <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[13px] text-muted">
        {[
          list.length > 0 ? (
            <span key="f" className="inline-flex items-center gap-1">
              {list.map((f) => <FormatIcon key={f} format={f} size={14} />)} {list.map((f, i) => (i === 0 ? FORMAT_INFO[f].label : FORMAT_INFO[f].label.toLowerCase())).join(" o ")}
            </span>
          ) : null,
          endedLabel || paused ? <span key="p">{pill.label}</span> : null,
          daysLeft != null ? <span key="d">{daysLeftText(daysLeft)}</span> : null,
          net != null && bar ? <span key="c">{bar.pct} % completada</span> : null,
        ]
          .filter(Boolean)
          .flatMap((el, i) => (i ? [<span key={`s${i}`} aria-hidden="true">·</span>, el] : [el]))}
      </p>
      <div className="mt-3 flex flex-col gap-4 md:mt-4 md:grid md:grid-cols-[minmax(0,1.08fr)_minmax(0,1fr)] md:items-start md:gap-5">
        <div className="contents md:block">
          <div className="flex items-start gap-3 md:gap-4">
            <AppCover image={c.cover_url} video={c.cover_video_url} className="h-20 w-20 shrink-0 md:h-24 md:w-24" />
            <div className="min-w-0 flex-1">
              <h1 className="text-2xl font-extrabold leading-tight tracking-tight break-words md:text-[30px]">{c.name}</h1>
              <p className="truncate text-[15px] text-muted md:text-sm">{c.artist_name ?? c.song_title}</p>
              <FormatSound general={c.sound_url} byFormat={byFormat} />
            </div>
            <FormatButtons locked={!!app && app.status !== "rejected"} />
          </div>
          <div className="contents md:mt-5 md:block md:space-y-4">
            {c.kind === "macro" && (
              <p className="vz-app-card px-4 py-3 text-sm text-foreground/80">Propuesta directa del artista a tu precio fijo{collabType === "music" ? "" : " de macroinfluencer"}{c.max_videos_per_creator ? `: ${c.max_videos_per_creator} vídeo${c.max_videos_per_creator === 1 ? "" : "s"}` : ""}. {app?.status === "countered" ? "Acéptala o recházala; no se negocia." : ""}{collabType ? ` Pasos: ${COLLAB_STAGES[collabType].map((st) => STAGE_LABEL[st].toLowerCase()).join(" → ")}, con 24 h para cada uno; el artista aprueba cada paso antes del siguiente.` : ""}</p>
            )}
            {missingLink && !v.isIn && v.availability === "abierta" && v.platforms.some((p) => p.reviewing) && (
              <Notice tone="warn" title={`Estamos revisando tu cuenta de ${v.platforms.filter((p) => p.reviewing).map((p) => platformLabel(p.value)).join(" y ")}`}>Has cambiado de cuenta y la revisamos antes de que puedas proponer tu precio. Te avisamos por email en cuanto esté.</Notice>
            )}
            {missingLink && !v.isIn && v.availability === "abierta" && !v.platforms.some((p) => p.reviewing) && (
              <Notice tone="warn" title={`Para participar conecta tu cuenta de ${v.platforms.map((p) => platformLabel(p.value)).join(" o ")}`} action={<Link href="/app/creador/cuentas-vinculadas" className="btn-secondary text-xs">Conectar cuenta</Link>}>Leemos tus cifras para calcular lo que puedes cobrar.</Notice>
            )}
            {proposal}
            {/* Web (como antes del rediseño): antes de proponer, lo que puede pedir con cada formato según su tramo de views. */}
            {!inApp && v.formats && !v.isIn && !cancelled && (
              <p className="vz-web-only text-[13px] text-muted">
                {formatRangesText(v.formats.list.map((f) => ({ format: f, minCents: v.formats!.bands[appPlatform]?.[f]?.minCents ?? null, maxCents: v.formats!.bands[appPlatform]?.[f]?.maxCents ?? null }))) || `Formatos: ${v.formats.list.map((f) => FORMAT_INFO[f].label).join(", ")}. Tu precio sale de tus views: vincula y mide tu cuenta para verlo.`}
              </p>
            )}
            {/* La invitación a competir por la bolsa, solo mientras se puede entrar o publicar: cerrada, la bolsa sigue abajo. */}
            {firstPrize > 0 && !ended && (
              <a href="#bolsa" className="vz-app-dark flex items-center gap-3 px-4 py-3.5 text-[15px] font-semibold">
                <Icon name="trophy" size={22} className="shrink-0" />
                <span>Hasta {formatMoney(firstPrize)} extra si tu vídeo es de los que mejor funcionan (bolsa de premios)</span>
              </a>
            )}
            {leave && <div className="text-center">{leave}</div>}
            {/* Solo en la app de iOS, un «Reportar» discreto (App Store 1.2; C8 / A12 de la auditoría de Joan). */}
            <div className="text-center"><ReportButton target="campaign" id={c.id} /></div>
            {outNotice}
            {collabStage && collabType && (
              <CollabSteps campaignId={c.id} userId={s.userId} type={collabType} stage={collabStage} clock={stageClock({ collab_stage: app!.collab_stage, stage_due_at: app!.stage_due_at, stage_expired_at: app!.stage_expired_at, stage_extended: app!.stage_extended }, new Date(), c.status === "paused")} steps={collabSteps} canSend={review === "approved" && !paused} piece={app!.collab_piece} total={c.max_videos_per_creator ?? 1} />
            )}
            {!collabStage && v.overdue && <Notice tone="danger" title="Estás fuera de plazo">Tenías hasta el {formatDateTimeEs(app!.deadline_at!)} para publicar tu vídeo. Hazlo cuanto antes: el artista puede darte de baja.</Notice>}
            {!collabStage && !v.overdue && v.firstVideoDue && app?.deadline_at && (
              <Notice tone="info" title={`Tienes hasta el ${formatDateTimeEs(app.deadline_at)} para publicar tu vídeo`}>{app.net_cents != null && app.agreed_cents != null && app.net_cents < app.agreed_cents ? `Tu precio es ${formatMoney(app.agreed_cents)}: recibirás ${formatMoney(app.net_cents)} cuando verifiquemos que está publicado.` : `Cobras ${formatMoney(app.agreed_cents)} cuando lo den por bueno y verifiquemos que está publicado.`}</Notice>
            )}
            {!v.overdue && !v.firstVideoDue && v.firstVideoFrozen && (
              <Notice tone="info" title="Tu plazo para publicar el vídeo está congelado">{paused ? "La campaña está en pausa: el plazo no corre y se alarga lo que dure la pausa." : "Tu perfil tiene que estar aprobado para enviar vídeos: mientras tanto el plazo no corre y, al aprobarlo, se alarga lo que haya estado parado."}</Notice>
            )}
            {v.budgetShort && <Notice tone="warn" title="El presupuesto de esta campaña está agotado">No puedes enviar más vídeos hasta que el artista amplíe el presupuesto.</Notice>}
            {v.isIn && app && c.kind !== "macro" && isFormat(app.format) && videoDue(app, v.videos.filter((x) => x.status !== "changes_requested")) && !ended && !s.viewingAs && (
              <div className="vz-app-card px-4 pb-3"><ChangeFormat campaignId={c.id} current={app.format} formats={list} /></div>
            )}
            {(v.isIn || v.videos.length > 0) && (
              <section className="vz-app-card order-2 px-4 py-4 md:order-none" aria-labelledby="tus-videos">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <h2 id="tus-videos" className="text-lg font-extrabold">Tus vídeos</h2>
                  {v.canUpload && !beforePublish && !v.maxReached && !v.budgetShort && <VideoSubmit campaignId={c.id} userId={s.userId} platform={appPlatform} compact={v.videos.length > 0} />}
                </div>
                {v.isIn && v.maxReached && <p className="mb-3 text-sm text-muted">Has llegado al máximo de vídeos de esta campaña.</p>}
                {!v.canUpload && noUploadText && <p className="mb-3 text-sm text-muted">{noUploadText}</p>}
                {beforePublish && v.canUpload && <p className="mb-3 text-sm text-muted">Pegarás aquí el enlace cuando el artista apruebe tu borrador.</p>}
                <VideoList fee={app ? { markupPct: app.markup_pct, feePct: app.creator_fee_pct } : null} videos={v.videos} campaignId={c.id} userId={s.userId} platform={appPlatform} canResubmit={v.canUpload && !v.budgetShort} bonusDay={flow.bonus_day} startDate={c.start_date} publishBlock={publishBlockText(review)} />
              </section>
            )}
          </div>
        </div>
        <div className="contents md:block md:space-y-4">
          <div className="order-1 md:order-none">{requirements}</div>
          {bonus && <div className="order-1 md:order-none">{bonus}</div>}
          {prizePool && <div className="order-3 md:order-none">{prizePool}</div>}
        </div>
      </div>
    </AppFormatProvider>
  );
}

/** Días que le quedan a una campaña que termina el día `end` (0 = último día). */
function daysUntil(end: string): number {
  return Math.max(0, Math.ceil((new Date(`${end}T23:59:59`).getTime() - Date.now()) / 86_400_000) - 1);
}
