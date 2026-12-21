import { Fragment } from "react";
import Link from "next/link";
import { PageTitle } from "@/components/app/creator/ui";
import { CampaignCover } from "@/components/app/creator/CampaignCover";
import { Icon } from "@/components/app/icons";
import { requireRole } from "@/lib/auth";
import { getMyOrg, getOrgCampaignList } from "@/lib/orgs";
import { CAMPAIGN_STATUS, OPEN_CAMPAIGN_STATES } from "@/lib/org-types";
import { formatMoney, formatNumber } from "@/lib/pricing";
import { campaignBar, campaignSpentShownCents, toOrgGross } from "@/lib/economics";
import { fetchAll } from "@/lib/paginate";
import { canExtendBudget, upcomingPrizeReserveCents } from "@/lib/campaign-rules";
import { formatDateEs } from "@/lib/dates";
import { campaignServicePcts } from "@/lib/campaign-service";
import { createAdminClient } from "@/lib/supabase/admin";
import { must } from "@/lib/must";
import type { CampaignBudget } from "@/lib/database.types";
import { isAppRequest } from "@/lib/in-app";
import { SegmentedTabs } from "@/components/app/SegmentedTabs";
import { FormatIcon } from "@/components/app/FormatIcon";
import { campaignFormats, FORMAT_INFO } from "@/lib/campaign-formats";

export default async function ArtistCampaigns({ searchParams }: { searchParams: Promise<{ f?: string }> }) {
  const s = await requireRole("artist");
  const { f = "all" } = await searchParams;
  const bundle = await getMyOrg(s);
  // La lista y los contadores de cada campaña (propuestas, vídeos, views, publicaciones por revisar y bolsa) a la vez:
  // una sola función SQL (org_campaign_counts) en lugar de descargar todas las filas para contarlas. La bolsa es la de
  // campaign_budget: «quedan» es lo mismo que «Libre» en la ficha, con lo comprometido descontado (vídeos en
  // revisión, aprobados sin pagar y bonus reservados), no solo lo gastado. Solo service_role: getMyOrg ya comprobó
  // que la persona es miembro de la organización.
  const [campaigns, countRows, chargeRows] = await Promise.all([
    bundle ? getOrgCampaignList(bundle.org.id) : [],
    bundle ? createAdminClient().rpc("org_campaign_counts", { p_org: bundle.org.id }).then((r) => must(r, "contadores de las campañas") ?? []) : [],
    // Cargos de cada campaña: «Gastado» cargo a cargo, como Saldo (pregunta 3 de Codex).
    bundle ? fetchAll((from, to) => createAdminClient().from("org_transactions").select("campaign_id, kind, amount_cents, budget_used_cents").eq("org_id", bundle.org.id).not("budget_used_cents", "is", null).in("kind", ["charge", "adjustment"]).order("id").range(from, to)) : [],
  ]);
  const chargesOf = (id: string) => chargeRows.filter((t) => t.campaign_id === id);
  const spentShown = (id: string, spentNet: number, pct: number | null | undefined) => {
    const txs = chargesOf(id);
    return txs.some((t) => t.kind === "charge" && -t.amount_cents !== t.budget_used_cents) ? toOrgGross(spentNet, pct) : campaignSpentShownCents(txs, pct);
  };
  const countsBy = new Map(countRows.map((r) => [r.campaign_id, r]));
  const ZERO = { requested: 0, countered: 0, accepted: 0, submitted: 0, changes_requested: 0, approved: 0, views: 0, publications_review: 0, budget: null };
  const countsOf = (id: string) => countsBy.get(id) ?? ZERO;
  const budgetOf = (id: string) => (countsBy.get(id)?.budget ?? undefined) as unknown as CampaignBudget | undefined;
  const toReview = campaigns
    .map((c) => {
      const k = countsOf(c.id);
      // Publicaciones que la verificación automática dejó para revisión manual (#326): mismo criterio que el badge
      // del menú (orgPendingCounts) y el filtro «Publicación por revisar» de la campaña.
      return { c, proposals: k.requested, vids: k.submitted, pubsToReview: k.publications_review, approval: c.status === "pending_approval", countered: k.countered, changes: k.changes_requested, waiting: k.countered + k.changes_requested };
    })
    .filter((x) => x.proposals || x.vids || x.pubsToReview || x.approval || x.waiting);
  const open = (st: string) => (OPEN_CAMPAIGN_STATES as string[]).includes(st);
  const totalVideos = campaigns.reduce((a, c) => a + countsOf(c.id).approved, 0);
  const totalViews = campaigns.reduce((a, c) => a + Number(countsOf(c.id).views ?? 0), 0);
  // Enlace de cada fila: a lo primero que toca revisar; si solo hay cosas esperando al creador, a donde están (vídeos
  // con cambios pedidos: filtro «cambios» de la pestaña Vídeos; contraofertas: Propuestas).
  const reviewHref = (x: (typeof toReview)[number]) =>
    `/app/artista/campanas/${x.c.id}${x.proposals ? "?t=propuestas" : x.vids ? "?t=videos" : x.pubsToReview ? "?t=videos&estado=publicacion" : !x.approval && !x.countered && x.changes ? "?t=videos&estado=cambios" : "?t=propuestas"}`;

  // Web y app (especificación de RITMYA, Mis campañas; web desde el 26/11/2026): resumen de todas en azul, En marcha /
  // Pasadas y una tarjeta por
  // campaña con lo gastado, lo que queda, «Revisar» y «Ampliar».
  const inApp = await isAppRequest();
  // Cada campaña con su % de servicio (fijado al crearla, 05/12/2026); el resumen suma lo de cada una.
  const pcts = await campaignServicePcts(campaigns, () => bundle?.org.service_pct);
  const pctOf = (id: string) => pcts.get(id) ?? bundle?.org.service_pct;
  const paidGross = campaigns.reduce((a, c) => a + spentShown(c.id, budgetOf(c.id)?.spent_cents ?? 0, pctOf(c.id)), 0);
  const cpm = totalViews > 0 && paidGross > 0 ? paidGross / totalViews * 1000 : null;
  const pendingIds = new Set(toReview.filter((x) => x.proposals || x.vids || x.pubsToReview || x.approval).map((x) => x.c.id));
  const isOwner = bundle?.membership.role === "owner";
  const card = (c: (typeof campaigns)[number], past: boolean) => {
    const k = countsOf(c.id);
    const b = budgetOf(c.id);
    const pct = pctOf(c.id);
    const prizes = b ? (b.prize_reserved_cents ?? 0) + upcomingPrizeReserveCents(c.status, b) : 0;
    // Como en la ficha: «Quedan» solo baja al aprobar; lo comprometido (aceptados y vídeos en revisión) va aparte.
    const committed = b ? b.pending_cents + (b.agreed_reserved_cents ?? 0) + (b.bonus_reserved_cents ?? 0) : 0;
    const usedVideos = b ? b.spent_cents + (b.unpaid_cents ?? 0) + committed : 0;
    const bar = campaignBar(c.budget_cents, prizes, usedVideos, pct, committed);
    const closed = c.status === "finished" || c.status === "cancelled";
    const spentGross = spentShown(c.id, b?.spent_cents ?? 0, pct);
    // Como en la ficha: cerrada, sigue reservado lo que aún se puede pagar (vídeos aprobados por publicar, bonus y premios).
    const stillReserved = closed && b ? toOrgGross(b.pending_cents + (b.unpaid_cents ?? 0) + (b.bonus_reserved_cents ?? 0) + (b.prize_reserved_cents ?? 0), pct) : 0;
    const spentPct = bar && bar.total > 0 ? Math.min(100, Math.round((spentGross / bar.total) * 100)) : 0;
    const x = toReview.find((t) => t.c.id === c.id);
    const formats = campaignFormats(c);
    const st = CAMPAIGN_STATUS[c.status];
    return (
      <li key={c.id} className="vz-app-card p-3">
        <div className="flex gap-3">
          <div className="relative shrink-0">
            <CampaignCover image={c.cover_url} video={null} className="h-20 w-20" rounded="rounded-2xl" sizes="80px" />
            {pendingIds.has(c.id) && x && (
              <span className="absolute -right-1.5 -top-1.5 flex h-6 min-w-6 items-center justify-center rounded-full border-2 border-surface bg-brand px-1 text-xs font-extrabold tabular-nums text-on-brand">
                {Math.min(99, x.proposals + x.vids + x.pubsToReview + (x.approval ? 1 : 0))}<span className="sr-only"> por revisar</span>
              </span>
            )}
          </div>
          <div className="min-w-0 flex-1">
            <p className="line-clamp-2 text-[17px] font-extrabold leading-tight"><Link href={`/app/artista/campanas/${c.id}`} className="hover:text-brand-ink hover:underline">{c.name}</Link></p>
            <p className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-1.5 text-[13px] text-muted">
              {[c.artist_name, formats.length ? formats.map((f) => FORMAT_INFO[f].label).join(" o ") : null, c.status === "finished" && c.finished_at ? `terminó el ${formatDateEs(c.finished_at)}` : closed ? null : c.end_date ? `hasta el ${formatDateEs(c.end_date)}` : null].filter(Boolean).join(" · ")}
              {formats.map((f) => <FormatIcon key={f} format={f} size={13} />)}
            </p>
            {/* Recuento de la campaña, como en la lista anterior (contadores de org_campaign_counts). */}
            <p className="mt-0.5 text-[13px] text-muted"><strong className="tabular-nums text-foreground">{k.accepted}</strong> {k.accepted === 1 ? "creador" : "creadores"} · <strong className="tabular-nums text-foreground">{k.approved}</strong> {k.approved === 1 ? "aprobado" : "aprobados"} · <strong className="tabular-nums text-foreground">{k.requested}</strong> {k.requested === 1 ? "propuesta" : "propuestas"}</p>
            <p className="mt-1 text-sm"><strong className="tabular-nums">{formatNumber(Number(k.views ?? 0))}</strong> views{st ? <span className={`ml-2 rounded-full px-2 py-0.5 text-[11px] font-semibold ${st.tone}`}>{st.label}</span> : null}</p>
          </div>
        </div>
        {/* Fase 4 (especificación de RITMYA): campaña que Ritmya ha preparado y espera la aprobación del artista. */}
        {x?.approval && <p className="mt-3 rounded-2xl bg-cream px-3 py-2 text-[13px] font-semibold">Nueva campaña para aprobar: Ritmya la ha preparado para ti. Los creadores no la ven hasta que la apruebes.</p>}
        {bar && closed && (
          // Terminada o cancelada: lo no usado ya volvió al saldo libre, así que no se enseña «Quedan».
          <div className="mt-3">
            <div className="vz-app-track" role="img" aria-label={`${spentPct} % gastado`}><span style={{ width: `${Math.max(2, spentPct)}%` }} /></div>
            <div className="mt-1.5 flex justify-between text-[13px] text-muted"><span>{stillReserved > 0 ? `${formatMoney(stillReserved)} aún reservados` : "Lo demás volvió a tu saldo"}</span><span>Gastado {formatMoney(spentGross)} de {formatMoney(bar.total)}</span></div>
          </div>
        )}
        {bar && !closed && (
          <div className="mt-3">
            <div className="vz-app-track" role="img" aria-label={`Quedan ${formatMoney(bar.left)} de ${formatMoney(bar.total)}${bar.committed > 0 ? `, ${formatMoney(bar.committed)} comprometidos` : ""}`}><span style={{ width: `${Math.max(2, bar.total > 0 ? Math.round(((bar.prizes + bar.spent) / bar.total) * 100) : 0)}%` }} /></div>
            <div className="mt-1.5 flex justify-between gap-2 text-[13px] text-muted"><span>{bar.committed > 0 ? `Comprometido ${formatMoney(bar.committed)}` : `${bar.pct} % usado`}</span><span>Quedan {formatMoney(bar.left)} de {formatMoney(bar.total)}</span></div>
          </div>
        )}
        {/* Sin bolsa no hay barra: el único límite es el saldo; se enseña lo gastado, como en la lista anterior. */}
        {!bar && c.budget_cents == null && <p className="mt-3 text-[13px] text-muted">Sin presupuesto definido{b?.spent_cents ? ` · gastado ${formatMoney(toOrgGross(b.spent_cents, pct))}` : ""}</p>}
        <div className="mt-3 grid grid-cols-2 gap-2">
          {past ? (
            <>
              {/* Una campaña cerrada puede tener aún algo pendiente (vídeos o publicaciones por revisar). */}
              {x && <Link href={reviewHref(x)} className="vz-app-btn vz-app-btn-sm">Revisar</Link>}
              <Link href={`/app/artista/campanas/${c.id}/informe`} className={`vz-app-btn-ghost vz-app-btn-sm ${x ? "" : "col-span-2"}`}>Ver informe</Link>
            </>
          ) : (
            <>
              <Link href={x?.approval ? `/app/artista/campanas/${c.id}` : x ? reviewHref(x) : `/app/artista/campanas/${c.id}`} className="vz-app-btn vz-app-btn-sm">{x?.approval ? "Revisar y aprobar" : "Revisar"}</Link>
              {/* «Ampliar» solo cuando la ficha enseña «Ampliar bolsa» (misma regla: canExtendBudget y responsable). */}
              {isOwner && !canExtendBudget(c.status, c.budget_cents) ? <Link href={inApp ? `/app/artista/campanas/${c.id}?ampliar=1` : `/app/artista/campanas/${c.id}#ampliar-bolsa`} className="vz-app-btn-ghost vz-app-btn-sm"><Icon name="banknote" size={18} /> Ampliar</Link> : <Link href={`/app/artista/campanas/${c.id}/informe`} className="vz-app-btn-ghost vz-app-btn-sm">Informe</Link>}
            </>
          )}
        </div>
      </li>
    );
  };
  const running = campaigns.filter((c) => open(c.status));
  const past = campaigns.filter((c) => !open(c.status));
  const empty = (t: string) => <p className="vz-app-card px-5 py-6 text-center text-[15px] text-muted">{t}</p>;
  return (
    <>
      <PageTitle title="Mis campañas" subtitle="Pagas solo por vídeos aprobados. Cada campaña tiene su presupuesto y su equipo de creadores." />
      <section className="vz-app-dark mb-5 grid grid-cols-2 gap-3 px-5 py-5 md:grid-cols-4 md:px-6" aria-label="Resumen de todas las campañas">
        <div><p className="text-xs opacity-75">Views</p><p className="text-2xl font-extrabold tabular-nums">{formatNumber(totalViews)}</p></div>
        <div><p className="text-xs opacity-75">Pagado</p><p className="text-2xl font-extrabold tabular-nums">{formatMoney(paidGross)}</p></div>
        <div><p className="text-xs opacity-75">Vídeos aprobados</p><p className="text-2xl font-extrabold tabular-nums">{totalVideos}</p></div>
        <div><p className="text-xs opacity-75">Coste por 1.000 views</p><p className="text-2xl font-extrabold tabular-nums">{cpm != null ? formatMoney(Math.round(cpm)) : "—"}</p></div>
      </section>
      <SegmentedTabs
        label="Campañas"
        initial={f === "closed" ? "pasadas" : "marcha"}
        segments={[{ id: "marcha", label: "En marcha", dot: pendingIds.size > 0 }, { id: "pasadas", label: "Pasadas" }]}
        panels={[
          <Fragment key="marcha">{running.length ? <ul className="space-y-3 md:grid md:grid-cols-2 md:items-start md:gap-4 md:space-y-0">{running.map((c) => card(c, false))}</ul> : empty(inApp ? "Aún no tienes campañas en marcha. Crea una con el botón del centro." : "Aún no tienes campañas en marcha. Crea una con «Crear campaña».")}</Fragment>,
          <Fragment key="pasadas">{past.length ? <ul className="space-y-3 md:grid md:grid-cols-2 md:items-start md:gap-4 md:space-y-0">{past.map((c) => card(c, true))}</ul> : empty("Aquí verás las campañas terminadas, con su informe.")}</Fragment>,
        ]}
      />
    </>
  );
}
