import Link from "next/link";
import { createAdminClient } from "@/lib/supabase/admin";
import { Banner, EmptyState, Notice } from "@/components/app/creator/ui";
import { CampaignCover } from "@/components/app/creator/CampaignCover";
import { Icon } from "@/components/app/icons";
import { requireRole } from "@/lib/auth";
import { getMyCreator } from "@/lib/creators";
import { applicationStatusOf, campaignBar, creatorFacingBudget, prizeReservedCents, toCreatorView } from "@/lib/economics";
import { formatMoney } from "@/lib/pricing";
import { platformInfo } from "@/lib/platforms";
import { AVAILABILITY_LABEL, isLiveApplication, type Availability } from "@/lib/creator/rules";
import { availabilityOf, orgServicePcts } from "@/lib/creator/campaign";
import { BudgetProgress } from "@/components/app/campaign/BudgetProgress";
import { isRejectedFinal, SUSPENDED_TEXT } from "@/lib/creator/server";
import { createClient } from "@/lib/supabase/server";
import type { Campaign, CampaignApplication } from "@/lib/database.types";
import { bandsSpan, campaignFormats, FORMAT_INFO, formatBand, FORMATS, isFormat, parseCpmByFormat, pricingFormat, rangeText } from "@/lib/campaign-formats";
import { isAppRequest } from "@/lib/in-app";
import { AppCampaigns, type AppCampaignCard } from "./AppCampaigns";
import { cpmMedianFor } from "@/lib/pricing";
import { CampaignFormatBadges } from "@/components/app/campaign/CampaignTypeBadge";

export const metadata = { title: "Campañas" };

/**
 * Campañas: las suyas (propuesta viva o dentro), las abiertas que admiten creadores y, aparte, las pausadas o
 * terminadas en las que participa (#107). Una campaña llena, sin bolsa o terminada no sale como abierta (#120).
 */
export default async function CreatorCampaigns({ searchParams }: { searchParams: Promise<{ tipo?: string }> }) {
  const s = await requireRole("creator");
  // Filtro por formato (?tipo=dance_trend…, 13/11/2026): la campaña lo admite entre sus formatos. Otro valor = todas.
  const { tipo } = await searchParams;
  const typeFilter = isFormat(tipo) ? tipo : null;
  const [bundle, supabase] = await Promise.all([getMyCreator(s.userId), createClient()]);
  const review = bundle?.creator.review_status;
  const [{ data: campaigns }, { data: apps }, { data: videos }] = await Promise.all([
    // creator_campaigns_for(): abiertas + en las que tiene o tuvo propuesta, sin notas internas; solo desde el servidor.
    createAdminClient().rpc("creator_campaigns_for", { p_creator: s.userId }).order("created_at", { ascending: false }),
    supabase.from("campaign_applications").select("*").eq("creator_id", s.userId),
    supabase.from("campaign_videos").select("campaign_id").eq("creator_id", s.userId),
  ]);
  // Bloqueos (App Store 1.2): las campañas de organizaciones bloqueadas (por él o que le bloquearon) no salen, salvo
  // en las que ya tiene propuesta.
  const { data: blocks } = await createAdminClient().from("user_blocks").select("org_id").eq("creator_id", s.userId);
  const blockedOrgs = new Set((blocks ?? []).map((b) => b.org_id));
  const all = (campaigns ?? []).filter((c) => !blockedOrgs.has(c.org_id) || (apps ?? []).some((a) => a.campaign_id === c.id));
  const list = typeFilter ? all.filter((c) => campaignFormats(c).includes(typeFilter)) : all;
  const [avail, pcts] = await Promise.all([availabilityOf(list), orgServicePcts(list.map((c) => c.org_id))]);
  // Importes sin el sobreprecio de Ritmya: lo que ve y cobra el creador.
  const creatorApps = (apps ?? []).map((a) => toCreatorView(a));
  const appOf = (id: string) => creatorApps.find((a) => a.campaign_id === id) ?? null;
  const running = (c: Campaign) => c.status === "approved" || c.status === "active";
  const a = (c: Campaign): Availability => avail.get(c.id)?.availability ?? "cerrada";
  const mine = list.filter((c) => running(c) && a(c) !== "terminada" && isLiveApplication(appOf(c.id)?.status));
  const open = list.filter((c) => !mine.includes(c) && a(c) === "abierta" && !["accepted", "rejected", "removed"].includes(appOf(c.id)?.status ?? ""));
  // También las propuestas vivas (enviadas o con contraoferta) de campañas en pausa o con la fecha de fin pasada, y las
  // rechazadas (12/11/2026): el creador sigue viendo la campaña («Esta vez no»), aunque no puede volver a proponer.
  const past = list.filter((c) => !mine.includes(c) && !open.includes(c) && (isLiveApplication(appOf(c.id)?.status) || appOf(c.id)?.status === "rejected" || appOf(c.id)?.agreed_cents != null || (videos ?? []).some((v) => v.campaign_id === c.id)));

  // App de iOS (diseño del 19/11/2026): tarjetas con portada, % completado, precio y «Proponer».
  if (await isAppRequest()) {
    const appCard = (c: Campaign): AppCampaignCard => {
      const app = appOf(c.id);
      const base = app ? applicationStatusOf(app, c.status) : null;
      const state = !running(c) ? ({ paused: "Pausada", finished: "Terminada", cancelled: "Cancelada" } as Record<string, string>)[c.status] : a(c) !== "abierta" && !app ? AVAILABILITY_LABEL[a(c)].label : null;
      const status: AppCampaignCard["status"] =
        app?.status === "accepted" ? { label: "Dentro", tone: "ok" }
        : app?.status === "countered" ? { label: "Contraoferta", tone: "brand" }
        : app?.status === "requested" ? { label: "Enviada", tone: "warn" }
        : app?.status === "rejected" ? { label: base?.label === "Rechazado" ? "Esta vez no" : (base?.label ?? "Cerrada"), tone: "muted" }
        : app?.status === "removed" ? { label: "De baja", tone: "muted" }
        : state ? { label: state, tone: "muted" } : null;
      const cents = app?.status === "accepted" ? app.agreed_cents : app?.status === "countered" ? app.counter_cents : app?.status === "requested" ? app.proposed_cents : status ? null : recommendedCents(c, bundle?.accounts ?? [], avail.get(c.id)?.free ?? null);
      const bar = creatorFacingBudget(c.budget_cents, Number(c.platform_pct)) != null ? campaignBar(c.budget_cents, prizeReservedCents(c), Math.max(0, (avail.get(c.id)?.spent ?? 0) - prizeReservedCents(c)), pcts.get(c.org_id) ?? 20) : null;
      return { id: c.id, name: c.name, artist: c.artist_name, formats: campaignFormats(c), cover: c.cover_url, video: c.cover_video_url, pct: bar?.pct ?? null, price: cents != null ? formatMoney(cents) : null, status };
    };
    const notice = review === "suspended" ? <Notice tone="danger" title="Tu perfil está suspendido">{SUSPENDED_TEXT}</Notice>
      : isRejectedFinal(bundle?.creator) ? <Notice tone="danger" title="Tu perfil no ha sido aprobado">Puedes ver las campañas, pero no participar en ellas. Si crees que es un error, escríbenos desde Ayuda.</Notice>
      : review !== "approved" ? <Notice tone="warn" title="Tu perfil aún no está aprobado">Puedes ver las campañas; para proponer tu precio tenemos que aprobar tu perfil (menos de 24 h).</Notice>
      : undefined;
    const emptyText = typeFilter && all.length ? `No hay campañas de ${FORMAT_INFO[typeFilter].label.toLowerCase()} abiertas ahora mismo.` : mine.length || past.length ? "No hay más campañas abiertas ahora mismo." : "Todavía no hay campañas abiertas. Las nuevas aparecen aquí en cuanto se abren.";
    // Las que siguen en marcha (sin entrar esta vez) aparte de las pausadas o terminadas.
    const stillRunning = (c: Campaign) => running(c) && a(c) !== "terminada";
    return <AppCampaigns filter={typeFilter} mine={mine.map(appCard)} open={open.map(appCard)} out={past.filter(stillRunning).map(appCard)} ended={past.filter((c) => !stillRunning(c)).map(appCard)} notice={notice} emptyText={emptyText} />;
  }

  const card = (c: Campaign) => {
    const app = appOf(c.id);
    const net = creatorFacingBudget(c.budget_cents, Number(c.platform_pct));
    // Rechazado: el creador lo ve como «Esta vez no», igual que en la ficha (ApplyButton).
    const base = app ? applicationStatusOf(app, c.status) : null;
    const st = base && app?.status === "rejected" && base.label === "Rechazado" ? { ...base, label: "Esta vez no", tone: "bg-foreground/[0.07] text-foreground/80" } : base;
    const state = !running(c) ? ({ paused: "Pausada", finished: "Terminada", cancelled: "Cancelada" } as Record<string, string>)[c.status] : a(c) !== "abierta" && !app ? AVAILABILITY_LABEL[a(c)].label : null;
    return <CampaignCard key={c.id} c={c} app={app} net={net} spent={avail.get(c.id)?.spent ?? 0} pct={pcts.get(c.org_id) ?? 20} status={st} state={state} range={formatSummary(c, bundle?.accounts ?? [], avail.get(c.id)?.free ?? null)} />;
  };

  return (
    <>
      <Banner icon="campaigns" title="Nuestras" highlight="campañas" subtitle="Canciones que buscan creadores como tú. Propones tu precio y el artista lo acepta o te hace una contraoferta." />
      {review === "suspended" ? (
        <div className="mb-6"><Notice tone="danger" title="Tu perfil está suspendido">{SUSPENDED_TEXT}</Notice></div>
      ) : isRejectedFinal(bundle?.creator) ? (
        <div className="mb-6"><Notice tone="danger" title="Tu perfil no ha sido aprobado">Puedes ver las campañas, pero no participar en ellas. Si crees que es un error, escríbenos desde Ayuda.</Notice></div>
      ) : review !== "approved" ? (
        <div className="mb-6"><Notice tone="warn" title="Tu perfil aún no está aprobado">Puedes ver las campañas, pero para proponer tu precio necesitamos aprobar tu perfil primero.</Notice></div>
      ) : null}
      {all.length > 0 && (
        <nav aria-label="Filtrar por formato" className="mb-6 flex flex-wrap gap-2 text-xs">
          <Link href="/app/creador/campanas" aria-current={!typeFilter ? "page" : undefined} className={`inline-flex min-h-11 items-center rounded-md border px-3 font-medium ${!typeFilter ? "border-foreground bg-foreground text-white" : "border-border bg-surface text-foreground/80 hover:text-foreground"}`}>Todas</Link>
          {FORMATS.map((t) => (
            <Link key={t} href={`/app/creador/campanas?tipo=${t}`} scroll={false} aria-current={typeFilter === t ? "page" : undefined} className={`inline-flex min-h-11 items-center gap-1.5 rounded-md border px-3 font-medium ${typeFilter === t ? "border-foreground bg-foreground text-white" : "border-border bg-surface text-foreground/80 hover:text-foreground"}`}>
              <Icon name={FORMAT_INFO[t].icon} size={14} /> {FORMAT_INFO[t].label}
            </Link>
          ))}
        </nav>
      )}
      {mine.length > 0 && (
        <section className="mb-8" aria-labelledby="tus-campanas">
          <h2 id="tus-campanas" className="mb-3 text-sm font-semibold">Tus campañas</h2>
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{mine.map(card)}</div>
        </section>
      )}
      <section aria-labelledby="abiertas">
        <h2 id="abiertas" className={mine.length || past.length ? "mb-3 text-sm font-semibold" : "sr-only"}>Abiertas</h2>
        {open.length ? (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{open.map(card)}</div>
        ) : mine.length || past.length ? (
          <p className="text-sm text-subtle">No hay más campañas abiertas{typeFilter ? ` de este formato (${FORMAT_INFO[typeFilter].label})` : ""} ahora mismo.</p>
        ) : typeFilter && all.length ? (
          <EmptyState icon="campaigns" title={`No hay campañas de ${FORMAT_INFO[typeFilter].label.toLowerCase()}`} text="Prueba con otro formato o mira todas las campañas abiertas." />
        ) : (
          <EmptyState icon="campaigns" title="Todavía no hay campañas abiertas" text="Estamos cerrando las próximas con artistas y sellos. Vuelve a mirar pronto: las nuevas aparecen aquí en cuanto se abren." />
        )}
      </section>
      {past.length > 0 && (
        <section className="mt-8" aria-labelledby="anteriores">
          <h2 id="anteriores" className="mb-3 text-sm font-bold ">Pausadas, terminadas o en las que esta vez no has entrado</h2>
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{past.map(card)}</div>
        </section>
      )}
    </>
  );
}

/**
 * «Puedes pedir de X a Y € por vídeo» de una campaña con formatos: el mínimo más bajo y el máximo más alto de sus
 * formatos según su tramo de views (19/11/2026, src/lib/cpm-tiers.ts), con la media de creator_reference_median.
 */
function formatSummary(c: Campaign, accounts: { platform: string; median_views_30d: number | null; link_status?: string | null }[], free: number | null): string | null {
  const byFormat = parseCpmByFormat(c.cpm_by_format);
  if (!byFormat) return null;
  const platform = (c.platforms ?? ["tiktok"]).find((p) => accounts.some((a) => a.platform === p && a.link_status === "linked")) ?? c.platforms?.[0] ?? "tiktok";
  const median = cpmMedianFor(accounts, platform);
  const span = bandsSpan(campaignFormats(c).filter((f) => byFormat[f] != null).map((f) => formatBand({ median, format: f, campaignMaxCents: c.suggested_max_cents, freeCents: free })));
  return span == null ? null : `Puedes pedir ${rangeText(span.minCents, span.maxCents)} por vídeo`;
}

/**
 * Precio de partida que se enseña en la tarjeta de la app: el centro de su rango (al euro) con el primer formato de la
 * campaña, como el que propone la ficha (creatorCampaignView). null sin sus views medidas.
 */
function recommendedCents(c: Campaign, accounts: { platform: string; median_views_30d: number | null; link_status?: string | null }[], free: number | null): number | null {
  const platform = (c.platforms ?? ["tiktok"]).find((p) => accounts.some((a) => a.platform === p && a.link_status === "linked")) ?? c.platforms?.[0] ?? "tiktok";
  const median = cpmMedianFor(accounts, platform);
  const formats = campaignFormats(c);
  const band = formatBand({ median, format: formats[0] ?? pricingFormat(null, c), campaignMaxCents: c.suggested_max_cents, freeCents: free });
  if (!band) return null;
  return Math.min(band.maxCents, Math.max(band.minCents, Math.round((band.minCents + band.maxCents) / 200) * 100));
}

function CampaignCard({ c, app, net, spent, pct, status, state, range }: { c: Campaign; app: (CampaignApplication & { net_cents: number | null }) | null; net: number | null; spent: number; pct: number; status: { label: string; tone: string } | null; state: string | null; range?: string | null }) {
  return (
    <Link href={`/app/creador/campanas/${c.id}`} className="group flex flex-col overflow-hidden rounded-xl border border-border bg-surface transition hover:border-brand/50 focus-visible:outline-2 focus-visible:outline-brand">
      <CampaignCover image={c.cover_url} video={c.cover_video_url} className="aspect-[16/10]" rounded="rounded-none" lazy />
      <div className="flex flex-1 flex-col gap-2 p-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="truncate font-semibold group-hover:text-brand">{c.name}</p>
            <p className="truncate text-xs text-subtle">{[c.artist_name, c.song_title].filter(Boolean).join(" – ") || "—"}</p>
            <div className="mt-1.5"><CampaignFormatBadges c={c} /></div>
          </div>
          {status ? <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${status.tone}`}>{status.label}</span> : state ? <span className="shrink-0 rounded-full bg-foreground/[0.07] px-2 py-0.5 text-[11px] font-semibold text-foreground/80">{state}</span> : null}
        </div>
        {net != null && <BudgetProgress compact percentOnly bar={campaignBar(c.budget_cents, prizeReservedCents(c), Math.max(0, spent - prizeReservedCents(c)), pct)} />}
        <div className="mt-auto flex items-center justify-between gap-2 pt-1 text-xs text-subtle">
          <span className="flex items-center gap-1.5">
            {(c.platforms ?? ["tiktok"]).map((p) => <Icon key={p} name={platformInfo(p)?.icon ?? "tiktok"} size={13} />)}
            <span>{app?.agreed_cents ? (app.net_cents != null && app.net_cents < app.agreed_cents ? `Tu precio ${formatMoney(app.agreed_cents)} · recibirás ${formatMoney(app.net_cents)}` : `Cobras ${formatMoney(app.agreed_cents)} por vídeo`) : state ?? range ?? "Tú propones tu precio"}</span>
          </span>
          <span className="btn-secondary px-3 py-1 text-xs">Ver</span>
        </div>
      </div>
    </Link>
  );
}
