import Link from "next/link";
import { campaignServicePcts } from "@/lib/campaign-service";
import { CampaignServiceBadges, CampaignFormatBadges } from "@/components/app/campaign/CampaignTypeBadge";
import { Empty, PageTitle } from "@/components/app/ui";
import { FilterPills, Pagination, pageRange, redirectPastEnd } from "@/components/app/Pagination";
import { fetchAll } from "@/lib/paginate";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { CAMPAIGN_STATUS, CAMPAIGN_STATUSES, OPEN_CAMPAIGN_STATES } from "@/lib/org-types";
import { formatDateEs } from "@/lib/dates";
import { formatEur } from "@/lib/pricing";
import { toOrgGross } from "@/lib/economics";
import { budgetUsedCents } from "@/lib/campaign-rules";
import { must, mustCount } from "@/lib/must";
import { z } from "@/lib/validation";
import type { CampaignBudget, CampaignStatus } from "@/lib/database.types";
import { CampaignRowActions } from "./CampaignForms";
import { hasPermission } from "@/lib/admin-permissions";

/** «Ver todos» de la bandeja: campañas con elementos pendientes de cada tipo (admin_pending_ids, mismas reglas que los contadores). */
const PENDING: Record<string, string> = {
  propuestas: "creadores que piden entrar",
  videos: "vídeos en revisión",
  publicaciones: "publicaciones por verificar a mano",
  bonus: "bonus en juego sin views medidas",
  "sin-saldo": "publicaciones verificadas sin saldo para pagar",
  plazos: "plazos vencidos (vídeo sin entregar)",
  cambios: "cambios pedidos por la organización",
  ampliaciones: "ampliaciones de presupuesto pendientes",
};

const filters = z.object({
  pendiente: z.enum(Object.keys(PENDING) as [string, ...string[]]).optional().catch(undefined),
  estado: z.enum(["all", "open", ...CAMPAIGN_STATUSES] as [string, ...string[]]).catch("all"),
  org: z.string().uuid().optional().catch(undefined),
  q: z.string().trim().max(80).catch(""),
  pagina: z.string().optional(),
});

/** Campañas con búsqueda, filtros por estado y organización y paginación; conteos en SQL (#184, #188, #189). */
export default async function AdminCampaigns({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireRole("admin");
  const canManage = hasPermission(s.profile, "platform.manage");
  // La papelera, solo con el permiso que exige deleteCampaign.
  const canDelete = hasPermission(s.profile, "org.delete");
  const f = filters.parse({ q: "", ...(await searchParams) });
  const { page, from, to, size } = pageRange(f.pagina);
  const admin = createAdminClient();
  // Con «pendiente», la lista son las campañas con esos elementos (lo más antiguo primero), sin los demás filtros.
  const pending = f.pendiente ? must(await admin.rpc("admin_pending_ids", { p_kind: f.pendiente, p_limit: size, p_offset: from }), "campañas con pendientes") ?? [] : null;
  const pendingItems = new Map((pending ?? []).map((x) => [x.id, Number(x.items)]));
  let q = pending
    ? admin.from("campaigns").select("*", { count: "exact" }).in("id", pending.length ? pending.map((x) => x.id) : ["00000000-0000-0000-0000-000000000000"])
    : admin.from("campaigns").select("*", { count: "exact" }).order("created_at", { ascending: false }).range(from, to);
  if (pending) {
    // Sin más filtros: la lista es la de pendientes.
  } else if (f.estado === "open") q = q.in("status", OPEN_CAMPAIGN_STATES); // las mismas «abiertas» que el panel de la organización
  else if (f.estado !== "all") q = q.eq("status", f.estado as CampaignStatus);
  if (f.org && !pending) q = q.eq("org_id", f.org);
  if (f.q && !pending) {
    const t = f.q.replace(/[%_,()]/g, " ");
    q = q.or(`name.ilike.%${t}%,artist_name.ilike.%${t}%,song_title.ilike.%${t}%`);
  }
  const filterParams = { estado: f.estado, org: f.org, q: f.q || undefined };
  const params = f.pendiente ? { pendiente: f.pendiente } : filterParams;
  // Todas las organizaciones (id y nombre) para el filtro y la columna, sin el corte silencioso de 1000 filas.
  const [res, orgs] = await Promise.all([q, fetchAll((a, b) => admin.from("organizations").select("id, name, service_pct").order("name").order("id").range(a, b))]);
  if (pending) {
    // Página más allá de la última: sin filas no llega el total; se pide (una fila) y se va a la última página.
    if (!pending.length && page > 1) {
      const probe = must(await admin.rpc("admin_pending_ids", { p_kind: f.pendiente!, p_limit: 1, p_offset: 0 }), "campañas con pendientes") ?? [];
      redirectPastEnd({ data: [], error: null, count: Number(probe[0]?.total ?? 0) }, { page, size, base: "/app/admin/campanas", params });
    }
  } else redirectPastEnd(res, { page, size, base: "/app/admin/campanas", params });
  const { rows: listed, count: listedCount } = mustCount(res, "campañas");
  // En el orden de la lista de pendientes (lo más antiguo primero) y con su total.
  const campaigns = pending ? pending.flatMap((x) => listed.find((c) => c.id === x.id) ?? []) : listed;
  const count = pending ? Number(pending[0]?.total ?? 0) : listedCount;
  const orgName = new Map(orgs.map((o) => [o.id, o.name]));
  const orgPct = new Map(orgs.map((o) => [o.id, Number(o.service_pct ?? 0)]));
  // Cada campaña con su % (fijado al crearla, 05/12/2026).
  const campaignPct = await campaignServicePcts(campaigns, (orgId) => (orgId ? orgPct.get(orgId) : 0));
  const stats = campaigns.length ? must(await admin.rpc("admin_campaign_stats", { p_ids: campaigns.map((c) => c.id) }), "propuestas por campaña") ?? [] : [];
  const byCampaign = new Map(stats.map((s) => [s.campaign_id, s]));
  // Presupuesto comprometido de cada campaña (Joan, 18/12/2026): gastado + aceptados sin vídeo + vídeos en revisión +
  // bonus y premios reservados, la misma cuenta que la ficha. Una lectura por campaña de la página; si falla, «—».
  const committed = new Map(
    await Promise.all(
      campaigns.map(async (c) => {
        const { data, error } = await admin.rpc("campaign_budget", { p_campaign: c.id });
        return [c.id, error || !data ? null : budgetUsedCents(data as unknown as CampaignBudget) + Number((data as unknown as CampaignBudget).pending_cents ?? 0)] as const;
      }),
    ),
  );
  // Lista vacía: el texto dice qué filtro la deja vacía.
  const orgFilter = f.org ? orgName.get(f.org) ?? "esa organización" : null;
  const emptyTitle = f.pendiente
    ? `Ninguna campaña con ${PENDING[f.pendiente]}`
    : f.q || f.org || f.estado !== "all"
      ? [
          `Ninguna campaña${f.estado === "open" ? " abierta" : f.estado !== "all" ? ` «${CAMPAIGN_STATUS[f.estado as CampaignStatus]?.label ?? f.estado}»` : ""}`,
          orgFilter ? ` de ${orgFilter}` : "",
          f.q ? ` que coincida con «${f.q}»` : "",
        ].join("")
      : "Todavía no hay campañas";

  return (
    <>
      <PageTitle title="Campañas" intro="Las proponen las organizaciones desde su panel (o las creas tú para una); las revisas y las publicas, y los creadores se apuntan desde el suyo." actions={canManage ? <Link href="/app/admin/campanas/nueva" className="btn-primary">+ Nueva campaña</Link> : undefined} />
      <div className="mb-4 space-y-2">
        {f.pendiente && (
          <p className="text-sm">
            Campañas con {PENDING[f.pendiente]} <Link href="/app/admin/campanas" className="badge bg-brand-soft text-brand">✕<span className="sr-only"> (quitar filtro)</span></Link>
          </p>
        )}
        <FilterPills base="/app/admin/campanas" params={filterParams} name="estado" value={f.estado} options={[["all", "Todas"], ["open", "Abiertas"], ...CAMPAIGN_STATUSES.map((s) => [s, CAMPAIGN_STATUS[s].label] as [string, string])]} label="Estado de la campaña" />
        <form className="flex flex-wrap gap-2" role="search">
          <input type="hidden" name="estado" value={f.estado} />
          <label className="sr-only" htmlFor="f-org">Organización</label>
          <select id="f-org" name="org" className="input max-w-64" defaultValue={f.org ?? ""}>
            <option value="">Todas las organizaciones</option>
            {orgs.map((o) => (<option key={o.id} value={o.id}>{o.name}</option>))}
          </select>
          <label className="sr-only" htmlFor="buscar-campana">Buscar campañas</label>
          <input id="buscar-campana" className="input max-w-64" name="q" defaultValue={f.q} placeholder="Nombre, artista o canción" />
          <button className="btn-secondary">Filtrar</button>
        </form>
      </div>
      {!campaigns.length ? (
        <Empty title={emptyTitle} text={f.pendiente ? "No queda nada de esto por hacer." : f.q || f.org || f.estado !== "all" ? "Prueba con otro estado, otra organización u otra búsqueda." : canManage ? "Crea la primera para un artista o sello." : undefined} />
      ) : (
        <div className="overflow-x-auto rounded-[var(--radius-card)] border border-border bg-surface">
          <table className="w-full text-sm">
            <thead className="bg-background text-left text-xs uppercase tracking-wide text-muted">
              <tr><th className="px-4 py-2">Campaña</th><th className="px-4 py-2">Organización</th><th className="px-4 py-2 text-right">Presupuesto (total del artista)</th><th className="px-4 py-2 text-right" title="Gastado, aceptados sin vídeo, vídeos en revisión, bonus y premios reservados (total del artista).">Comprometido</th><th className="px-4 py-2 text-right">Apuntados</th><th className="px-4 py-2">Fechas</th><th className="px-4 py-2">Estado</th><th className="px-4 py-2"><span className="sr-only">Acciones</span></th></tr>
            </thead>
            <tbody className="divide-y divide-border">
              {campaigns.map((c) => {
                const st = byCampaign.get(c.id);
                return (
                  <tr key={c.id} className="hover:bg-background/60">
                    <td className="px-4 py-2">
                      <Link href={`/app/admin/campanas/${c.id}`} className="font-medium hover:underline">{c.name}</Link>
                      {c.kind === "macro" && <span className="badge ml-1.5 bg-brand-soft text-brand-ink">Macro</span>}
                      <div className="text-xs text-muted">{[c.artist_name, c.song_title].filter(Boolean).join(" – ")}</div>
                      <div className="mt-1 flex flex-wrap gap-1"><CampaignFormatBadges c={c} tone="bg-border text-muted" /><CampaignServiceBadges c={c} tone="bg-brand-soft text-brand" /></div>
                    </td>
                    <td className="px-4 py-2"><Link href={`/app/admin/artistas/${c.org_id}`} className="hover:underline">{orgName.get(c.org_id) ?? "—"}</Link></td>
                    {/* Presupuesto total (lo que paga la organización), como en la ficha. */}
                    <td className="px-4 py-2 text-right">{c.budget_cents ? formatEur(toOrgGross(c.budget_cents, campaignPct.get(c.id) ?? 0)) : "—"}</td>
                    <td className="px-4 py-2 text-right">
                      {(() => {
                        const used = committed.get(c.id);
                        if (used == null) return "—";
                        const pct = c.budget_cents ? Math.min(100, Math.round((used / c.budget_cents) * 100)) : null;
                        return (
                          <>
                            {formatEur(toOrgGross(used, campaignPct.get(c.id) ?? 0))}
                            {pct != null && (
                              <div className="ml-auto mt-1 h-1.5 w-20 overflow-hidden rounded-full bg-border" role="img" aria-label={`${pct} % del presupuesto comprometido`}>
                                <span className="block h-full rounded-full bg-brand" style={{ width: `${Math.max(2, pct)}%` }} />
                              </div>
                            )}
                            {pct != null && <div className="text-[11px] text-muted">{pct} %</div>}
                          </>
                        );
                      })()}
                    </td>
                    <td className="px-4 py-2 text-right">
                      {st?.accepted ?? 0} <span className="text-xs text-muted">/ {st?.applications ?? 0}</span>
                      {st?.requested ? <div className="text-[11px] text-warn">{st.requested} por decidir</div> : null}
                      {st?.videos_submitted ? <div className="text-[11px] text-warn">{st.videos_submitted} vídeo(s) en revisión</div> : null}
                      {f.pendiente && pendingItems.get(c.id) ? <div className="text-[11px] text-warn">{pendingItems.get(c.id)} {PENDING[f.pendiente]}</div> : null}
                    </td>
                    <td className="px-4 py-2 text-xs text-muted">{formatDateEs(c.start_date)} → {formatDateEs(c.end_date)}</td>
                    <td className="px-4 py-2"><span className={`badge ${CAMPAIGN_STATUS[c.status].light}`}>{CAMPAIGN_STATUS[c.status].label}</span></td>
                    <td className="px-2 py-3">{canManage && <CampaignRowActions id={c.id} name={c.name} status={c.status} canDelete={canDelete} />}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <Pagination base="/app/admin/campanas" params={params} page={page} size={size} total={count} shown={campaigns.length} label="campañas" />
    </>
  );
}
