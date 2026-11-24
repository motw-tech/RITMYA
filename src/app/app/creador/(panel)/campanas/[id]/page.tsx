import Link from "next/link";
import { CampaignFormatBadges } from "@/components/app/campaign/CampaignTypeBadge";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { Notice, Panel, SectionTitle } from "@/components/app/creator/ui";
import { CampaignCover } from "@/components/app/creator/CampaignCover";
import { VideoList } from "@/components/app/creator/VideoList";
import { Icon } from "@/components/app/icons";
import { requireRole } from "@/lib/auth";
import { getMyCreator } from "@/lib/creators";
import { campaignBar, cancellationReason, creatorFacingBudget, deliveryLabel, prizeReservedCents } from "@/lib/economics";
import { formatEur, formatMoney } from "@/lib/pricing";
import { campaignFormats, FORMAT_INFO, formatRangesText, isFormat, type Format } from "@/lib/campaign-formats";
import { targetProblem, targetText } from "@/lib/campaign-target";
import { parseFormatBriefs, tagsText } from "@/lib/campaign-form";
import { anonymizePrizeInfo, campaignPrizeInfo } from "@/lib/prize-data";
import { PrizeBoard } from "@/components/app/PrizeBoard";
import { platformInfo, platformLabel } from "@/lib/platforms";
import { AVAILABILITY_LABEL, publishBlockText } from "@/lib/creator/rules";
import { creatorCampaignView, orgServicePcts } from "@/lib/creator/campaign";
import { BudgetProgress } from "@/components/app/campaign/BudgetProgress";
import { getCommissions } from "@/lib/config";
import { Proposal } from "../ApplyButton";
import { VideoSubmit } from "../../videos/VideoSubmit";
import { LeaveButton } from "./LeaveButton";
import { BonusHint } from "@/components/app/creator/BonusHint";
import { getCampaignFlow } from "@/lib/campaign-settings";
import { formatDateEs, formatDateTimeEs } from "@/lib/dates";
import { SUSPENDED_TEXT } from "@/lib/creator/server";
import { LinkifiedText } from "@/components/app/LinkifiedText";
import { isAppRequest } from "@/lib/in-app";
import { AppCover, daysLeftText } from "../AppCampaigns";
import { AppFormatProvider, FormatButtons, Requirements } from "./AppFormat";
import { AppPrizePool } from "@/components/app/creator/AppPrizePool";
import { FormatIcon } from "@/components/app/FormatIcon";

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
  const [flow, prizes, commissions, pcts, inApp] = await Promise.all([flowP, v.extra.prizes, getCommissions(), orgServicePcts([c.org_id]), isAppRequest()]);
  // Barra con el total que puso el artista: premios desde el inicio y lo usado en vídeos (docs/precios-y-comisiones.md).
  const prizesNet = prizeReservedCents(c);
  const bar = campaignBar(c.budget_cents, prizesNet, Math.max(0, v.spent - prizesNet), pcts.get(c.org_id) ?? 20);
  const rules = (c.rules ?? "").split("\n").map((r) => r.trim()).filter(Boolean);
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

  const proposal = cancelled ? null : notForYou ? (
    <p className={inApp ? "vz-app-card px-5 py-5 text-center text-[15px] text-muted" : "text-sm text-subtle"}>{notForYou}</p>
  ) : v.availability === "cerrada" && !app && !paused ? (
    <p className={inApp ? "vz-app-card px-5 py-5 text-center text-[15px] text-muted" : "text-sm text-subtle"}>{v.reason ?? "Esta campaña ya no admite creadores."}</p>
  ) : (
    <Proposal variant={inApp ? "app" : "web"} campaignId={c.id} app={app ? { ...app, platform: app.platform } : null} canApply={v.canPropose} reason={v.reason} platforms={v.platforms} ranges={v.ranges} campaignStatus={c.status} cpm={v.cpm ? { prices: v.cpm.prices } : null} feePct={commissions.creator_fee_pct} formats={v.formats} />
  );
  // Solo con la campaña viva (withdraw_application rechaza las terminadas y canceladas).
  const leave = app && ["requested", "countered", "accepted"].includes(app.status) && ["approved", "active", "paused"].includes(c.status) ? <LeaveButton campaignId={c.id} accepted={v.isIn} payOn={flow.pay_on} /> : null;
  // Al cancelar la campaña los creadores quedan fuera con el motivo: no es una baja por algo que hicieran (#349).
  const outNotice = cancelled ? (
    <Notice tone="warn" title="Campaña cancelada">{cancelReason ? `Motivo: ${cancelReason}` : "El artista o Ritmya han cancelado la campaña."}{v.videos.some((x) => x.status === "approved") ? " Tus vídeos aprobados se mantienen." : ""}</Notice>
  ) : (
    app?.status === "removed" && <Notice tone="danger" title="Te han dado de baja de esta campaña">{app.counter_note}</Notice>
  );

  // App de iOS (especificación de RITMYA, fase 2): una línea con formatos, días y %; portada, título, «Sonido» y los
  // botones de formato; tu precio; la banda de la bolsa; requisitos; tus vídeos y la bolsa de premios.
  if (inApp) {
    const list = v.formats?.list ?? campaignFormats(c);
    const daysLeft = c.end_date && !ended ? daysUntil(c.end_date) : null;
    const prizeInfo = prizes && prizes !== "error" ? prizes : null;
    const firstPrize = prizeInfo?.amounts[0] ?? 0;
    const tags = c.hashtags?.length ? `${c.hashtags.some((h) => h.startsWith("@")) ? (c.hashtags.every((h) => h.startsWith("@")) ? "Menciones obligatorias" : "Hashtags y menciones obligatorias") : "Hashtags obligatorios"}: ${tagsText(c.hashtags)}` : null;
    return (
      <AppFormatProvider list={list} initial={isFormat(app?.format) ? app.format : null}>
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
        <div className="mt-3 flex items-start gap-3">
          <AppCover image={c.cover_url} video={c.cover_video_url} className="h-20 w-20 shrink-0" />
          <div className="min-w-0 flex-1">
            <h1 className="text-2xl font-extrabold leading-tight tracking-tight break-words">{c.name}</h1>
            <p className="truncate text-[15px] text-muted">{c.artist_name ?? c.song_title}</p>
            {c.sound_url && <a href={c.sound_url} target="_blank" rel="noreferrer noopener" className="mt-0.5 inline-flex min-h-8 items-center gap-1 text-[15px] font-semibold text-brand-ink"><Icon name="music" size={15} /> Sonido</a>}
          </div>
          <FormatButtons locked={!!app && app.status !== "rejected"} />
        </div>
        <div className="mt-5 space-y-4">
          {c.kind === "macro" && (
            <p className="vz-app-card px-4 py-3 text-sm text-foreground/80">Propuesta directa del artista a tu precio fijo de macroinfluencer{c.max_videos_per_creator ? `: ${c.max_videos_per_creator} vídeo${c.max_videos_per_creator === 1 ? "" : "s"}` : ""}. Acéptala o recházala; no se negocia.</p>
          )}
          {missingLink && !v.isIn && v.availability === "abierta" && (
            <Notice tone="warn" title={`Para participar conecta tu cuenta de ${v.platforms.map((p) => platformLabel(p.value)).join(" o ")}`} action={<Link href="/app/creador/cuentas-vinculadas" className="btn-secondary text-xs">Conectar cuenta</Link>}>Leemos tus cifras para calcular lo que puedes cobrar.</Notice>
          )}
          {proposal}
          {firstPrize > 0 && (
            <a href="#bolsa" className="vz-app-dark flex items-center gap-3 px-4 py-3.5 text-[15px] font-semibold">
              <Icon name="trophy" size={22} className="shrink-0" />
              <span>Hasta {formatEur(firstPrize)} extra si tu vídeo es de los que mejor funcionan (bolsa de premios)</span>
            </a>
          )}
          {leave && <div className="text-center">{leave}</div>}
          {outNotice}
          {v.overdue && <Notice tone="danger" title="Estás fuera de plazo">Tenías hasta el {formatDateTimeEs(app!.deadline_at!)} para publicar tu vídeo. Hazlo cuanto antes: el artista puede darte de baja.</Notice>}
          {v.budgetShort && <Notice tone="warn" title="La bolsa de esta campaña está agotada">No puedes enviar más vídeos hasta que el artista amplíe la bolsa.</Notice>}
          <Requirements
            brief={c.brief ? <LinkifiedText text={c.brief} /> : null}
            exampleUrl={c.material_url}
            byFormat={byFormat}
            items={[
              ...(forWho ? [`Pueden participar: ${forWho}`] : []),
              `${deliveryLabel(c.delivery_days)} para publicar desde que te aceptan`,
              "Vídeo de mínimo 15 segundos, con tu cara",
              "Sound oficial de la campaña, sin cortar ni acelerar",
              ...(tags ? [tags] : []),
              ...rules.map((r, i) => <LinkifiedText key={i} text={r} />),
              "Publicado al menos 30 días",
            ]}
          />
          {(v.isIn || v.videos.length > 0) && (
            <section className="vz-app-card px-4 py-4" aria-labelledby="tus-videos">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h2 id="tus-videos" className="text-lg font-extrabold">Tus vídeos</h2>
                {v.canUpload && !v.maxReached && !v.budgetShort && <VideoSubmit campaignId={c.id} userId={s.userId} platform={appPlatform} compact={v.videos.length > 0} />}
              </div>
              {!v.canUpload && noUploadText && <p className="mb-3 text-sm text-muted">{noUploadText}</p>}
              <VideoList fee={app ? { markupPct: app.markup_pct, feePct: app.creator_fee_pct } : null} videos={v.videos} campaignId={c.id} userId={s.userId} platform={appPlatform} canResubmit={v.canUpload && !v.budgetShort} bonusDay={flow.bonus_day} startDate={c.start_date} publishBlock={publishBlockText(review)} />
            </section>
          )}
          {prizeInfo ? <AppPrizePool info={prizeInfo} meId={s.userId} /> : prizes === "error" ? <p className="vz-app-card px-4 py-4 text-sm text-muted">No hemos podido cargar la bolsa de premios. Inténtalo de nuevo en unos minutos.</p> : null}
        </div>
      </AppFormatProvider>
    );
  }

  return (
    <>
      {(
      <>
      <Link href="/app/creador/campanas" className="vz-text-btn mb-4 inline-flex items-center gap-1 text-xs text-subtle hover:text-foreground"><Icon name="arrow" size={14} className="rotate-180" /> Volver a campañas</Link>

      <div className="grid grid-cols-1 gap-0 overflow-hidden rounded-xl border border-border bg-surface lg:grid-cols-[minmax(0,440px)_minmax(0,1fr)]">
        <CampaignCover image={c.cover_url} video={c.cover_video_url} className="aspect-[16/10]" rounded="rounded-none" sizes="(min-width: 1024px) 440px, 100vw" />
        <div className="flex flex-col gap-4 p-6 sm:p-8">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${pill.tone}`}>{pill.label}</span>
            {v.platforms.map((p) => (
              <span key={p.value} className="inline-flex items-center gap-1 text-[11px] text-subtle" title={platformLabel(p.value)}>
                <Icon name={platformInfo(p.value)?.icon ?? "tiktok"} size={14} /> <span className="sr-only sm:not-sr-only">{platformLabel(p.value)}</span>
              </span>
            ))}
            <CampaignFormatBadges c={c} />
            {c.end_date && !endedLabel && <span className="text-[11px] text-dim">{ended ? "terminó el" : "hasta el"} {formatDateEs(c.end_date)}</span>}
          </div>
          <div>
            <h1 className="text-2xl font-semibold leading-tight sm:text-3xl">{c.name}</h1>
            <p className="mt-1 text-sm text-subtle">{[c.artist_name, c.song_title].filter(Boolean).join(" – ")}</p>
          </div>
          <div>
            {/* El creador ve cuánto se ha completado la campaña en %, sin euros (12/11/2026); premios desde el inicio. */}
            <p className="text-[11px] text-dim">Estado de la campaña</p>
            {net != null && bar ? <div className="mt-2"><BudgetProgress compact percentOnly bar={bar} /></div> : <p className="text-xl font-semibold">Abierta</p>}
            <p className="mt-1 text-[11px] text-dim">{v.creatorsIn} {v.creatorsIn === 1 ? "creador" : "creadores"} dentro{c.max_creators ? ` · máx. ${c.max_creators}` : ""} · plazo para entregar el vídeo: {deliveryLabel(c.delivery_days)} desde que te aceptan</p>
          </div>
          <div className="mt-auto space-y-3">
            {c.kind === "macro" && (
              <p className="rounded-lg border border-brand/30 bg-brand-soft px-3 py-2 text-xs text-foreground/80">
                Propuesta directa del artista a tu precio fijo de macroinfluencer{c.max_videos_per_creator ? `: ${c.max_videos_per_creator} vídeo${c.max_videos_per_creator === 1 ? "" : "s"}` : ""}. Acéptala o recházala; no se negocia.
              </p>
            )}
            {/* Por formato: antes de proponer, lo que puede pedir con cada formato según su tramo de views (19/11/2026). */}
            {v.formats && !v.isIn && !cancelled && (
              <p className="text-xs text-subtle">
                {formatRangesText(v.formats.list.map((f) => ({ format: f, minCents: v.formats!.bands[appPlatform]?.[f]?.minCents ?? null, maxCents: v.formats!.bands[appPlatform]?.[f]?.maxCents ?? null }))) || `Formatos: ${v.formats.list.map((f) => FORMAT_INFO[f].label).join(", ")}. Tu precio sale de tus views: vincula y mide tu cuenta para verlo.`}
              </p>
            )}
            {proposal}
            {leave}
            {outNotice}
          </div>
        </div>
      </div>
      </>
      )}

      {missingLink && !v.isIn && v.availability === "abierta" && (
        <div className="mt-6">
          <Notice tone="warn" title={`Para participar necesitas conectar tu cuenta de ${v.platforms.map((p) => platformLabel(p.value)).join(" o ")}`} action={<Link href="/app/creador/cuentas-vinculadas" className="btn-secondary text-xs">Conectar cuenta</Link>}>
            Escribe tu usuario y leemos tus cifras: con ellas calculamos lo que puedes cobrar.
          </Notice>
        </div>
      )}
      {v.overdue && (
        <div className="mt-6"><Notice tone="danger" title="Estás fuera de plazo">Tenías hasta el {formatDateTimeEs(app!.deadline_at!)} para entregar tu vídeo. Entrégalo cuanto antes: el artista puede darte un aviso o darte de baja.</Notice></div>
      )}
      {!v.overdue && v.firstVideoDue && app?.deadline_at && (
        <div className="mt-6"><Notice tone="info" title={`Tienes hasta el ${formatDateTimeEs(app.deadline_at)} para entregar tu vídeo`}>{app.net_cents != null && app.agreed_cents != null && app.net_cents < app.agreed_cents ? `Tu precio es ${formatMoney(app.agreed_cents)}: recibirás ${formatMoney(app.net_cents)} cuando verifiquemos que está publicado.` : `Cobras ${formatMoney(app.agreed_cents)} cuando lo den por bueno y verifiquemos que está publicado.`}</Notice></div>
      )}
      {!v.overdue && !v.firstVideoDue && v.firstVideoFrozen && (
        <div className="mt-6"><Notice tone="info" title="Tu plazo para entregar el vídeo está congelado">{paused ? "La campaña está en pausa: el plazo no corre y se alarga lo que dure la pausa." : "Tu perfil tiene que estar aprobado para enviar vídeos: mientras tanto el plazo no corre y, al aprobarlo, se alarga lo que haya estado parado."}</Notice></div>
      )}
      {/* Misma cuenta que submit_video: lo libre descuenta los borradores en revisión, los aprobados sin pagar y los bonus reservados (#354). */}
      {v.budgetShort && (
        <div className="mt-6"><Notice tone="warn" title="La bolsa de esta campaña está agotada">Lo que queda libre no cubre otro vídeo a tu precio. No puedes enviar más vídeos hasta que el artista amplíe la bolsa o se libere dinero.</Notice></div>
      )}

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
        <div className="space-y-6">
          <Panel>
            <SectionTitle icon="videos">Qué tiene que tener tu vídeo</SectionTitle>
            <p className="whitespace-pre-wrap text-sm text-foreground/80">{c.brief ? <LinkifiedText text={c.brief} /> : "El artista aún no ha publicado el brief."}</p>
            {forWho && <p className="mt-3 text-xs font-semibold">Pueden participar: {forWho}</p>}
            {/* Instrucciones y vídeo de ejemplo por formato (especificación de RITMYA). */}
            {Object.keys(byFormat).length > 0 && (
              <ul className="mt-4 space-y-3">
                {(Object.entries(byFormat) as [Format, { brief?: string; video_url?: string }][]).map(([f, b]) => (
                  <li key={f} className="rounded-lg bg-foreground/[0.03] px-3 py-2 text-sm">
                    <p className="flex items-center gap-1.5 font-semibold"><FormatIcon format={f} size={15} /> {FORMAT_INFO[f].label}</p>
                    {b.brief && <p className="mt-1 whitespace-pre-wrap text-foreground/80"><LinkifiedText text={b.brief} /></p>}
                    {b.video_url && <a href={b.video_url} target="_blank" rel="noreferrer noopener" className="mt-1 inline-flex min-h-11 items-center gap-1 text-xs font-semibold text-brand underline-offset-4 hover:underline"><Icon name="play" size={14} /> Ver vídeo de ejemplo de {FORMAT_INFO[f].label.toLowerCase()}</a>}
                  </li>
                ))}
              </ul>
            )}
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
              <VideoList fee={app ? { markupPct: app.markup_pct, feePct: app.creator_fee_pct } : null} videos={v.videos} campaignId={c.id} userId={s.userId} platform={appPlatform} canResubmit={v.canUpload && !v.budgetShort} bonusDay={flow.bonus_day} startDate={c.start_date} publishBlock={publishBlockText(review)} />
            </Panel>
          )}
        </div>

        <div className="space-y-6">
          <Panel>
            <SectionTitle icon="shield">Reglas</SectionTitle>
            <ul className="divide-y divide-border text-sm">
              {rules.map((r, i) => (
                <li key={i} className="flex items-start gap-2 py-2"><Icon name="check" size={14} className="mt-0.5 shrink-0 text-brand" /><span className="min-w-0 [overflow-wrap:anywhere]"><LinkifiedText text={r} /></span></li>
              ))}
              <li className="flex items-center justify-between py-2 text-foreground/80"><span>Redes</span><strong className="text-foreground">{v.platforms.map((p) => platformLabel(p.value)).join(", ")}</strong></li>
              <li className="flex items-center justify-between py-2 text-foreground/80"><span>Plazo para entregar el vídeo</span><strong className="text-foreground">{deliveryLabel(c.delivery_days)}</strong></li>
              {c.end_date && <li className="flex items-center justify-between py-2 text-foreground/80"><span>Termina</span><strong className="text-foreground">{formatDateEs(c.end_date)}</strong></li>}
              {c.hashtags?.length ? <li className="flex items-center justify-between gap-3 py-2 text-foreground/80"><span>{c.hashtags.some((h) => h.startsWith("@")) ? (c.hashtags.every((h) => h.startsWith("@")) ? "Menciones obligatorias" : "Hashtags y menciones obligatorias") : "Hashtags obligatorios"}</span><strong className="min-w-0 text-right text-foreground [overflow-wrap:anywhere]">{tagsText(c.hashtags)}</strong></li> : null}
              {/* Sin CPM para el creador (reunión del 09/11/2026): solo ve lo que cobra. */}
              {/* Bonus por vídeo de campañas anteriores a la bolsa de premios: solo el que se fijó al aceptarle. */}
              {c.prize_pool_pct == null && v.isIn && <BonusHint target={app?.bonus_target_views ?? null} cents={app?.bonus_cents ?? null} bonusDay={flow.bonus_day} />}
            </ul>
          </Panel>
          {prizes && (
            <Panel>
              <SectionTitle icon="money">Bolsa de premios</SectionTitle>
              <p className="-mt-2 mb-3 text-sm text-subtle">Premio para los mejores creadores · <Link href="/app/creador/premios" className="text-brand underline">¿Cómo funciona el ranking?</Link></p>
              {prizes === "error" ? <p className="text-sm text-subtle">No hemos podido cargar la bolsa de premios. Inténtalo de nuevo en unos minutos.</p> : <PrizeBoard info={prizes} meId={s.userId} limit={5} audience="creator" />}
            </Panel>
          )}
        </div>
      </div>
    </>
  );
}

/** Días que le quedan a una campaña que termina el día `end` (0 = último día). */
function daysUntil(end: string): number {
  return Math.max(0, Math.ceil((new Date(`${end}T23:59:59`).getTime() - Date.now()) / 86_400_000) - 1);
}
