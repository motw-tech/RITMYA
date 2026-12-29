import Link from "next/link";
import { createAdminClient } from "@/lib/supabase/admin";
import { Notice } from "@/components/app/creator/ui";
import { requireRole } from "@/lib/auth";
import { getMyCreator } from "@/lib/creators";
import { applicationStatusOf, campaignBar, creatorFacingBudget, prizeReservedCents, toCreatorView } from "@/lib/economics";
import { formatMoney } from "@/lib/pricing";
import { isAppRequest } from "@/lib/in-app";
import { AVAILABILITY_LABEL, isLiveApplication, type Availability } from "@/lib/creator/rules";
import { availabilityOf, campaignPctsFor } from "@/lib/creator/campaign";
import { isRejectedFinal, SUSPENDED_TEXT } from "@/lib/creator/server";
import { createClient } from "@/lib/supabase/server";
import type { Campaign } from "@/lib/database.types";
import { campaignFormats, FORMAT_INFO, isFormat, pricingFormat } from "@/lib/campaign-formats";
import { AppCampaigns, type AppCampaignCard, type AppPastCard, type AppPendingItem } from "./AppCampaigns";
import { creatorTodo } from "@/lib/creator/todo";
import { prizeAmounts } from "@/lib/prizes";
import { targetProblem } from "@/lib/campaign-target";

export const metadata = { title: "Campañas" };

/**
 * Campañas (web y app, el mismo diseño desde el 26/11/2026): lo pendiente arriba y las abiertas en las que aún no ha
 * propuesto. Lo suyo (propuestas, vídeos, terminadas) está en Mis campañas. Una campaña llena, sin bolsa o terminada
 * no sale como abierta (#120).
 */
export default async function CreatorCampaigns({ searchParams }: { searchParams: Promise<{ tipo?: string }> }) {
  const s = await requireRole("creator");
  // Filtro por formato (?tipo=dance_trend…, 13/11/2026): la campaña lo admite entre sus formatos. Otro valor = todas.
  const { tipo } = await searchParams;
  const typeFilter = isFormat(tipo) ? tipo : null;
  // Todo lo que no depende de otra consulta, a la vez (audio de Joan, 10/12/2026: la app «va lenta»). Antes eran cinco
  // tandas seguidas; ahora dos.
  const supabase = await createClient();
  const [bundle, { data: campaigns }, { data: apps }, { data: videos }, inApp, todo] = await Promise.all([
    getMyCreator(s.userId),
    // creator_campaigns_for(): abiertas + en las que tiene o tuvo propuesta, sin notas internas; solo desde el servidor.
    createAdminClient().rpc("creator_campaigns_for", { p_creator: s.userId }).order("created_at", { ascending: false }),
    supabase.from("campaign_applications").select("*").eq("creator_id", s.userId),
    supabase.from("campaign_videos").select("campaign_id, status").eq("creator_id", s.userId),
    isAppRequest(),
    creatorTodo(s.userId),
  ]);
  const review = bundle?.creator.review_status;
  // Quién puede participar (especificación de RITMYA): si la campaña es solo para chicos, chicas o unas ciudades y el
  // creador no encaja, no le sale (salvo que ya tenga propuesta en ella).
  const hasApp = (id: string) => (apps ?? []).some((a) => a.campaign_id === id);
  // Los bloqueos antiguos ya no ocultan campañas («Bloquear» se quitó el 06/12/2026, C8 / A12).
  const all = (campaigns ?? []).filter((c) => !targetProblem(c, bundle?.creator ?? {}) || hasApp(c.id));
  const list = typeFilter ? all.filter((c) => campaignFormats(c).includes(typeFilter)) : all;
  const [avail, pcts] = await Promise.all([availabilityOf(list), campaignPctsFor(list)]);
  // Importes sin el sobreprecio de Ritmya: lo que ve y cobra el creador.
  const creatorApps = (apps ?? []).map((a) => toCreatorView(a));
  const appOf = (id: string) => creatorApps.find((a) => a.campaign_id === id) ?? null;
  const running = (c: Campaign) => c.status === "approved" || c.status === "active";
  const a = (c: Campaign): Availability => avail.get(c.id)?.availability ?? "cerrada";
  const mine = list.filter((c) => running(c) && a(c) !== "terminada" && isLiveApplication(appOf(c.id)?.status));
  // Quien ya hizo su vídeo y salió no puede volver a proponerse: no le sale entre las abiertas (29/12/2026).
  const done = (id: string) => (videos ?? []).some((v) => v.campaign_id === id && v.status === "approved");
  const open = list.filter((c) => !mine.includes(c) && !done(c.id) && a(c) === "abierta" && !["accepted", "rejected", "removed"].includes(appOf(c.id)?.status ?? ""));
  // Solo en la web (como antes del rediseño): las propuestas vivas de campañas en pausa o con la fecha de fin pasada, las
  // rechazadas («Esta vez no») y en las que entró. La app no las enseña (lo suyo está en Mis campañas).
  const past = inApp ? [] : list.filter((c) => !mine.includes(c) && !open.includes(c) && (isLiveApplication(appOf(c.id)?.status) || appOf(c.id)?.status === "rejected" || appOf(c.id)?.agreed_cents != null || (videos ?? []).some((v) => v.campaign_id === c.id)));
  const pastCard = (c: Campaign): AppPastCard => {
    const app = appOf(c.id);
    // Rechazado: el creador lo ve como «Esta vez no», igual que en la ficha (ApplyButton).
    const base = app ? applicationStatusOf(app, c.status) : null;
    const status = base && app?.status === "rejected" && base.label === "Rechazado" ? "Esta vez no" : base?.label ?? null;
    const state = !running(c) ? ({ paused: "Pausada", finished: "Terminada", cancelled: "Cancelada" } as Record<string, string>)[c.status] ?? null : a(c) !== "abierta" && !app ? AVAILABILITY_LABEL[a(c)].label : null;
    const price = app?.agreed_cents ? (app.net_cents != null && app.net_cents < app.agreed_cents ? `Tu precio ${formatMoney(app.agreed_cents)} · recibirás ${formatMoney(app.net_cents)}` : `Cobras ${formatMoney(app.agreed_cents)} por vídeo`) : null;
    return { id: c.id, name: c.name, artist: c.artist_name, cover: c.cover_url, video: c.cover_video_url, status, state, price };
  };

  // Web y app (especificación de RITMYA, fase 2; web desde el 26/11/2026): «Pendientes» (poco tiempo para publicar o vídeo rechazado) y las
  // abiertas en las que aún no ha propuesto, con «Hasta X € extra» y «Participar». Lo suyo está en Mis campañas.
  const appCard = (c: Campaign): AppCampaignCard => {
    const bar = creatorFacingBudget(c.budget_cents, Number(c.platform_pct)) != null ? campaignBar(c.budget_cents, prizeReservedCents(c), Math.max(0, (avail.get(c.id)?.spent ?? 0) - prizeReservedCents(c)), pcts.get(c.id) ?? 20) : null;
    const daysLeft = c.end_date ? daysUntil(c.end_date) : null;
    const first = c.prize_pool_pct ? prizeAmounts(c.budget_cents, (c.prize_split ?? []).map(Number))[0] ?? null : null;
    return { id: c.id, name: c.name, artist: c.artist_name, formats: campaignFormats(c).length ? campaignFormats(c) : c.cpm_eur != null ? [pricingFormat(null, c)] : [], cover: c.cover_url, video: c.cover_video_url, pct: bar?.pct ?? null, daysLeft, firstPrizeCents: first && first > 0 ? first : null };
  };
  const pending: AppPendingItem[] = todo.flatMap((t): AppPendingItem[] =>
    t.kind === "first" || t.kind === "publish"
      ? [{ id: t.id, campaign: t.campaignName, kind: "time", hours: t.deadline ? hoursUntil(t.deadline) : null }]
      : t.kind === "changes" || t.kind === "failed"
      ? [{ id: t.id, campaign: t.campaignName, kind: "rejected", hours: null }]
      : [],
  );
  const notice = review === "suspended" ? <Notice tone="danger" title="Tu perfil está suspendido">{SUSPENDED_TEXT}</Notice>
    : isRejectedFinal(bundle?.creator) ? <Notice tone="danger" title="Tu perfil no ha sido aprobado">Puedes ver las campañas, pero no participar en ellas. Si crees que es un error, escríbenos desde Ayuda.</Notice>
    : review === "rejected" ? (
      <Notice tone="danger" title="Necesitamos cambios en tu perfil" action={<Link href={inApp ? "/app/creador/cuenta/perfil" : "/app/creador/cuenta"} className="vz-app-btn vz-app-btn-sm shrink-0 !min-h-9 px-4 text-sm">Revisar perfil</Link>}>
        {bundle?.creator.review_note || "Revisa tu perfil y vuelve a enviarlo."} Mientras tanto puedes ver las campañas, pero no participar.
      </Notice>
    )
    : review !== "approved" ? <Notice tone="warn" title="Tu perfil aún no está aprobado">Puedes ver las campañas; para participar tenemos que aprobar tu perfil (menos de 24 h).</Notice>
    : undefined;
  const emptyText = typeFilter && all.length ? `No hay campañas de ${FORMAT_INFO[typeFilter].label.toLowerCase()} abiertas ahora mismo.` : "No hay campañas abiertas ahora mismo. Las nuevas aparecen aquí en cuanto se abren.";
  return <AppCampaigns filter={typeFilter} open={open.map(appCard)} pending={pending} notice={notice} emptyText={emptyText} past={past.map(pastCard)} />;
}

/** Días que le quedan a una campaña que termina el día `end` (0 = último día). */
function daysUntil(end: string): number {
  return Math.max(0, Math.ceil((new Date(`${end}T23:59:59`).getTime() - Date.now()) / 86_400_000) - 1);
}

/** Horas enteras que quedan hasta `iso` (0 si ya pasó). */
function hoursUntil(iso: string): number {
  return Math.max(0, Math.floor((new Date(iso).getTime() - Date.now()) / 3_600_000));
}

