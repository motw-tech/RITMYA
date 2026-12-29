import { Fragment } from "react";

// Publicar el enlace lee el vídeo y la cuenta (y abre enlaces cortos): puede tardar más que el límite por defecto.
export const maxDuration = 60;
import { isFormat } from "@/lib/campaign-formats";
import Link from "next/link";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { creatorTodo } from "@/lib/creator/todo";
import { creatorNetCents, creatorShareCents } from "@/lib/economics";
import { anonymizePrizeInfo, campaignPrizeInfo } from "@/lib/prize-data";
import { myPrizeText } from "@/components/app/creator/AppPrizePool";
import { PublishLink } from "./PublishLink";
import { ChangeFormat } from "../campanas/[id]/ChangeFormat";
import { isHeld, videoMoneyView } from "@/lib/creator/video-money";
import { formatMoney } from "@/lib/pricing";
import { reportError } from "@/lib/db";
import { getMyCreator } from "@/lib/creators";
import { recentStrikes } from "@/lib/creator/rules";
import { missingDemographics } from "@/lib/creator/demographics";
import { Notice, PageTitle } from "@/components/app/creator/ui";
import { DemographicsNotice } from "@/components/app/creator/DemographicsNotice";
import { SegmentedTabs, type Segment } from "@/components/app/SegmentedTabs";
import { FormatIcon } from "@/components/app/FormatIcon";
import { Icon } from "@/components/app/icons";
import { CounterActions } from "../avisos/CounterActions";
import { LeaveButton } from "../campanas/[id]/LeaveButton";
import { BoostCodeForm } from "./BoostCodeForm";
import { isAppRequest } from "@/lib/in-app";

export const metadata = { title: "Mis campañas" };

const SEGMENT_IDS = ["solicitudes", "ofertas", "pendientes", "terminadas"] as const;

const TAG_TONE = { ok: "vz-app-tag-ok", review: "vz-app-tag-review", danger: "vz-app-tag-danger" };

/** «hace 2 h», «hace 1 día»… */
function since(iso: string | null): string {
  if (!iso) return "";
  const h = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 3600000));
  if (h < 1) return "hace un momento";
  if (h < 24) return `hace ${h} h`;
  const d = Math.round(h / 24);
  return `hace ${d} día${d > 1 ? "s" : ""}`;
}

/** Horas que quedan hasta un plazo (0 si ya pasó). */
const hoursLeft = (iso: string | null) => (iso ? Math.max(0, Math.ceil((new Date(iso).getTime() - Date.now()) / 3600000)) : null);

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="vz-app-card px-5 py-6 text-center text-[15px] text-muted">{children}</p>;
}

/**
 * Mis campañas del creador, en la app y en la web (especificación de RITMYA; web desde el 26/11/2026). Sustituye a la pestaña de Avisos: barra de apartados
 * Solicitudes · Ofertas · Pendientes de publicar · Terminadas, con punto naranja donde hay algo por hacer. Pendientes:
 * horas para publicar y el enlace ahí mismo; un vídeo rechazado se despliega con el motivo del artista. Terminadas:
 * lo que cobra, las views y la posición en la bolsa de premios. Arriba de Solicitudes, las peticiones de boost code.
 */
export default async function MyCampaigns({ searchParams }: { searchParams: Promise<{ apartado?: string }> }) {
  const s = await requireRole("creator");
  const admin = createAdminClient();
  const supabase = await createClient();
  // Todo lo que no depende de otra consulta, a la vez (audio de Joan, 10/12/2026: la app «va lenta»).
  const [sp, todo, bundle, { data: strikes }, { data: requested, error: e1 }, { data: videos, error: e2 }, inApp, { data: myApps }, { data: changeVids }, { data: boosts }, { data: moneyRows, error: e3 }] = await Promise.all([
    searchParams,
    creatorTodo(s.userId),
    getMyCreator(s.userId),
    supabase.from("creator_strikes").select("*").eq("creator_id", s.userId).order("created_at", { ascending: false }),
    admin.from("campaign_applications").select("id, campaign_id, proposed_cents, markup_pct, format, created_at").eq("creator_id", s.userId).eq("status", "requested").order("created_at", { ascending: false }).limit(30),
    admin
      .from("campaign_videos")
      .select("id, campaign_id, application_id, status, publication_status, views, created_at, org_comment")
      .eq("creator_id", s.userId)
      .in("status", ["submitted", "approved", "rejected"])
      .is("replaced_by", null)
      .order("created_at", { ascending: false })
      .limit(40),
    isAppRequest(),
    // Lo que cobra en cada campaña en la que está dentro (ya sin el sobreprecio ni la comisión) y el motivo de los rechazos.
    admin.from("campaign_applications").select("campaign_id, status, agreed_cents, markup_pct, creator_fee_pct, deadline_at, format").eq("creator_id", s.userId).limit(300),
    admin.from("campaign_videos").select("id, org_comment").eq("creator_id", s.userId).eq("status", "changes_requested").limit(50),
    // Boost code pedido por el artista y aún sin enviar (especificación de RITMYA).
    admin.from("campaign_videos").select("id, campaign_id").eq("creator_id", s.userId).not("boost_requested_at", "is", null).is("boost_code", null).order("boost_requested_at").limit(20),
    // En qué está el dinero de cada vídeo aprobado (en la cartera, retenido y por qué…) y su importe.
    admin.rpc("creator_video_money", { p_creator: s.userId }),
  ]);
  if (e1 || e2 || e3) reportError("MyCampaigns", e1 ?? e2 ?? e3, { userId: s.userId });
  const appOf = (campaignId: string) => (myApps ?? []).find((x) => x.campaign_id === campaignId);
  const accepted = (myApps ?? []).filter((x) => x.status === "accepted");
  const moneyOf = (videoId: string) => (moneyRows ?? []).find((m) => m.video_id === videoId);
  const netOf = (campaignId: string) => {
    const a = accepted.find((x) => x.campaign_id === campaignId);
    return a ? creatorNetCents(a.agreed_cents, a.markup_pct, a.creator_fee_pct) : null;
  };
  const deadlineOf = (campaignId: string) => accepted.find((x) => x.campaign_id === campaignId)?.deadline_at ?? null;
  const reasonOf = (videoId: string) => (changeVids ?? []).find((v) => v.id === videoId)?.org_comment ?? null;

  const counters = todo.filter((t) => t.kind === "counter");
  const toPublish = todo.filter((t) => t.kind === "first" || t.kind === "publish" || t.kind === "failed" || t.kind === "changes");
  // Terminadas: primero lo que está en revisión (enviado, o aprobado y sin verificar la publicación) y después lo cobrado.
  const finished = (videos ?? [])
    .filter((v) => !(v.status === "approved" && (v.publication_status === "pending" || v.publication_status === "failed")))
    .map((v) => {
      const m = moneyOf(v.id);
      const money = v.status === "approved" ? videoMoneyView(m?.state) : null;
      return { ...v, money, held: isHeld(m?.state), cents: m?.cents ?? null, state: v.status === "rejected" ? ("rejected" as const) : money || v.publication_status === "verified" ? ("paid" as const) : ("review" as const) };
    })
    .sort((a, b) => (a.state === "review" ? 0 : 1) - (b.state === "review" ? 0 : 1));

  const ids = [...new Set([...todo.filter((t) => t.kind !== "event").map((t) => t.campaignId), ...(requested ?? []).map((a) => a.campaign_id), ...finished.map((v) => v.campaign_id), ...(boosts ?? []).map((b) => b.campaign_id)])];
  const { data: camps } = ids.length ? await admin.from("campaigns").select("id, name, artist_name, kind, formats, content_type, budget_cents, prize_pool_pct, prize_split, prizes_settled_at, prizes_awarded_cents, prizes_released_cents, prizes_note, prizes_no_balance_at").in("id", ids) : { data: [] };
  // Posición en la bolsa de premios de las campañas de Terminadas (solo las que tienen bolsa); si falla, sin caja.
  const prizeCamps = (camps ?? []).filter((c) => c.prize_pool_pct && finished.some((v) => v.campaign_id === c.id && v.state !== "rejected"));
  const prizeText = new Map<string, string>();
  await Promise.all(prizeCamps.map(async (c) => {
    const info = await campaignPrizeInfo(c).catch(() => null);
    if (!info) return;
    const anon = anonymizePrizeInfo(info, s.userId);
    const scored = anon.winners.some((w) => w.creator_id === s.userId) || anon.standings.some((r) => r.creator_id === s.userId && r.rank <= anon.amounts.length);
    if (scored) prizeText.set(c.id, myPrizeText(anon, s.userId));
  }));
  const camp = (id: string) => camps?.find((c) => c.id === id);
  const head = (id: string, format?: string | null) => {
    const c = camp(id);
    // El formato con el que participa, no el primero de la campaña (26/12/2026: salía «Fotos» a quien hacía un vídeo).
    const f = format ?? appOf(id)?.format ?? (c?.formats?.length === 1 ? c.formats[0] : c?.formats?.length ? null : c?.content_type);
    return (
      <div className="min-w-0">
        <p className="truncate text-[17px] font-extrabold">{c?.name ?? "Campaña"}</p>
        <p className="mt-0.5 flex items-center gap-1.5 truncate text-sm text-muted">
          {c?.artist_name}
          {isFormat(f) && (
            <>
              <span aria-hidden="true">·</span>
              <FormatIcon format={f} size={15} label />
            </>
          )}
        </p>
      </div>
    );
  };

  const creator = bundle?.creator;
  const recent = recentStrikes(strikes ?? []);
  const initial = SEGMENT_IDS.includes(sp.apartado as (typeof SEGMENT_IDS)[number]) ? sp.apartado : "solicitudes";

  const segments: Segment[] = [
    { id: "solicitudes", label: "Solicitudes", dot: (boosts ?? []).length > 0 },
    { id: "ofertas", label: "Ofertas", dot: counters.length > 0 },
    { id: "pendientes", label: "Pendientes de publicar", wide: true, dot: toPublish.length > 0 },
    { id: "terminadas", label: "Terminadas" },
  ];

  const boostCards = (boosts ?? []).length ? (
    <ul className="mb-4 space-y-3">
      {(boosts ?? []).map((b) => (
        <li key={b.id}><BoostCodeForm videoId={b.id} artist={camp(b.campaign_id)?.artist_name || "El artista"} campaign={camp(b.campaign_id)?.name ?? "Campaña"} readOnly={!!s.viewingAs} /></li>
      ))}
    </ul>
  ) : null;
  const solicitudes = (requested ?? []).length ? (
    <>
      {boostCards}
      <p className="mb-3 text-sm text-muted">Campañas en las que esperas entrar.</p>
      <ul className="space-y-3 md:grid md:grid-cols-2 md:items-start md:gap-3.5 md:space-y-0">
        {(requested ?? []).map((a) => (
          <li key={a.id} className="vz-app-card p-4">
            <Link href={`/app/creador/campanas/${a.campaign_id}`} className="block">{head(a.campaign_id, a.format)}</Link>
            <div className="mt-3 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-sm">
              <span className="font-semibold">Pediste {formatMoney(creatorShareCents(a.proposed_cents, a.markup_pct))} · esperando al artista</span>
              <span className="text-muted">Enviada {since(a.created_at)}</span>
            </div>
            {!s.viewingAs && (
              <div className="mt-3">
                <LeaveButton campaignId={a.campaign_id} accepted={false} />
              </div>
            )}
          </li>
        ))}
      </ul>
    </>
  ) : (
    <>
      {boostCards}
      <Empty>Cuando pidas entrar en una campaña, la verás aquí mientras el artista decide.</Empty>
    </>
  );

  const ofertas = counters.length ? (
    <ul className="space-y-3 md:grid md:grid-cols-2 md:items-start md:gap-3.5 md:space-y-0">
      {counters.map((t) => {
        const artist = camp(t.campaignId)?.artist_name || "El artista";
        return (
          <li key={t.id} className="vz-app-card p-4">
            <Link href={`/app/creador/campanas/${t.campaignId}`} className="block">{head(t.campaignId)}</Link>
            <p className="vz-app-dark mt-3 px-4 py-3 font-semibold">
              {artist} te ha hecho una contraoferta por {formatMoney(t.cents)}
            </p>
            {t.cents && !s.viewingAs ? <CounterActions campaignId={t.campaignId} cents={t.cents} /> : null}
          </li>
        );
      })}
    </ul>
  ) : (
    <Empty>Si un artista te ofrece otro precio, te llegará aquí para que lo aceptes o lo rechaces.</Empty>
  );

  const pendientes = toPublish.length ? (
    <ul className="space-y-3 md:grid md:grid-cols-2 md:items-start md:gap-3.5 md:space-y-0">
      {toPublish.map((t) => {
        const rejected = t.kind === "changes" || t.kind === "failed";
        // Vídeo rechazado: el plazo de la propuesta. Enlace no comprobado: el del vídeo aprobado (publish_deadline_at).
        const hours = hoursLeft(t.kind === "changes" ? deadlineOf(t.campaignId) : t.deadline);
        const net = netOf(t.campaignId);
        const reason = t.kind === "changes" ? reasonOf(t.id) : null;
        const c = camp(t.campaignId);
        const format = appOf(t.campaignId)?.format;
        const photo = format === "photo_trend";
        // Solo antes de enviar el vídeo (o si le piden cambios); en las colaboraciones directas lo acuerdan con el artista.
        const formatPicker = isFormat(format) && !s.viewingAs && c?.kind !== "macro" && (t.kind === "first" || t.kind === "changes") ? <ChangeFormat campaignId={t.campaignId} current={format} formats={(c?.formats ?? []).filter(isFormat)} /> : null;
        return (
          <li key={t.id} className="vz-app-card p-4">
            <div className="flex items-start justify-between gap-3">
              {head(t.campaignId)}
              {net != null && <span className="shrink-0 text-2xl font-extrabold tabular-nums">{formatMoney(net)}</span>}
            </div>
            {rejected ? (
              <details className="group mt-3">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-3 [&::-webkit-details-marker]:hidden">
                  {/* UI-15: pedir cambios no es rechazar (rechazar es definitivo): ámbar y «Te piden cambios». */}
                  <span className={`font-bold ${t.kind === "changes" ? "text-warn" : "text-danger"}`}>{t.kind === "changes" ? "Te piden cambios en tu vídeo" : "No hemos podido comprobar tu enlace"}</span>
                  <span className="vz-app-btn vz-app-btn-sm group-open:hidden">Revisar</span>
                </summary>
                <div className="mt-3">
                  <p className="text-sm font-bold">Qué tienes que cambiar:</p>
                  <p className="mt-1 whitespace-pre-wrap text-[15px] text-foreground/85">{reason ?? (t.kind === "failed" ? "El enlace no es de un vídeo publicado en tu cuenta o no cumple los requisitos. Revisa que esté público y pega el enlace correcto." : "Revisa los requisitos de la campaña y vuelve a publicarlo.")}</p>
                  {hours !== null && <p className="mt-2 text-sm font-semibold text-brand-ink">Te quedan {hours} h para volver a publicarlo</p>}
                  {formatPicker}
                  {!s.viewingAs && <PublishLink campaignId={t.campaignId} videoId={t.kind === "failed" ? t.id : undefined} label="Enviar de nuevo" photo={photo} />}
                </div>
              </details>
            ) : (
              <>
                {hours !== null && (
                  <div className="vz-app-dark mt-3 px-4 py-3">
                    <p className="flex items-center gap-1.5 text-sm"><Icon name="clock" size={16} /> Te quedan para publicarlo</p>
                    <p className="mt-1 text-4xl font-extrabold tabular-nums">{hours} h</p>
                    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-navy-2" aria-hidden="true">
                      <span className="block h-full rounded-full bg-brand" style={{ width: `${Math.min(100, Math.max(3, (hours / 72) * 100))}%` }} />
                    </div>
                  </div>
                )}
                {formatPicker}
                {!s.viewingAs && <PublishLink campaignId={t.campaignId} videoId={t.kind === "publish" ? t.id : undefined} photo={photo} />}
              </>
            )}
            <Link href={`/app/creador/campanas/${t.campaignId}#requisitos`} className="mt-2 inline-flex min-h-11 items-center text-sm font-semibold text-brand-ink">Ver requisitos de la campaña</Link>
          </li>
        );
      })}
    </ul>
  ) : (
    <Empty>Cuando un artista te acepte, aquí verás cuánto tiempo te queda para publicar.</Empty>
  );

  const terminadas = finished.length ? (
    <ul className="space-y-3 md:grid md:grid-cols-2 md:items-start md:gap-3.5 md:space-y-0">
      {finished.map((v) => {
        // El importe de ese vídeo: con más de uno en la campaña, cada uno tiene su precio.
        const net = v.state === "rejected" ? null : v.cents ?? netOf(v.campaign_id);
        const tag = v.state === "review" ? { label: "En revisión", tone: "review" } : v.state === "rejected" ? { label: "Rechazado", tone: "danger" } : v.money ?? { label: "Aprobado", tone: "ok" };
        const prize = v.state !== "rejected" ? prizeText.get(v.campaign_id) : undefined;
        return (
          <li key={v.id} className="vz-app-card p-4">
            <div className="flex items-start justify-between gap-3">
              <Link href={`/app/creador/campanas/${v.campaign_id}`} className="block min-w-0">{head(v.campaign_id)}</Link>
              {net != null && <span className="shrink-0 text-xl font-extrabold tabular-nums">{formatMoney(net)}</span>}
            </div>
            <div className="mt-3 flex items-center justify-between gap-3 text-sm">
              <span className={`vz-app-tag ${TAG_TONE[tag.tone as keyof typeof TAG_TONE]}`}>{v.held && net != null ? `Retenido: ${formatMoney(net)}` : tag.label}</span>
              {v.views != null && v.state === "paid" && <span className="text-muted tabular-nums">{v.views.toLocaleString("es-ES")} views</span>}
            </div>
            {v.money?.why && <p className="mt-2 text-sm text-muted">{v.money.why}</p>}
            {v.state === "rejected" && v.org_comment && <p className="mt-2 text-sm text-muted">Motivo: {v.org_comment}</p>}
            {prize && (
              <p className="vz-app-dark mt-3 flex items-center gap-2 px-4 py-3 text-sm font-semibold">
                <Icon name="trophy" size={18} className="shrink-0" /> {prize}
              </p>
            )}
          </li>
        );
      })}
    </ul>
  ) : (
    <Empty>Aquí verás tus vídeos enviados: primero los que están en revisión y después los cobrados.</Empty>
  );
  // Todos sus vídeos (también los sustituidos, anulados o de hace tiempo) están en Vídeos.
  const allVideos = (
    <p className="mt-4 text-center">
      <Link href="/app/creador/videos" className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-brand-ink">Ver todos mis vídeos <Icon name="chevron" size={14} className="-rotate-90" /></Link>
    </p>
  );

  return (
    <>
      <PageTitle title="Mis campañas" subtitle="Tus solicitudes, ofertas y vídeos." />
      {recent.length > 0 && (
        <div className="mb-5">
          <Notice tone={recent.length >= 3 ? "danger" : "warn"} title={`Tienes ${recent.length} aviso${recent.length > 1 ? "s" : ""} en los últimos 90 días (con 3 revisamos tu cuenta)`} action={<Link href={inApp ? "/app/creador/cuenta/perfil#avisos" : "/app/creador/cuenta#avisos"} className="btn-secondary text-xs">Ver avisos</Link>}>
            Último: {recent[0].reason}
          </Notice>
        </div>
      )}
      {creator && missingDemographics(creator) && !s.viewingAs && <div className="mb-5"><DemographicsNotice href={inApp ? "/app/creador/cuenta/perfil#datos" : undefined} /></div>}
      <SegmentedTabs label="Apartados de Mis campañas" segments={segments} initial={initial} panels={[<Fragment key="solicitudes">{solicitudes}</Fragment>, <Fragment key="ofertas">{ofertas}</Fragment>, <Fragment key="pendientes">{pendientes}{allVideos}</Fragment>, <Fragment key="terminadas">{terminadas}{allVideos}</Fragment>]} />
    </>
  );
}
