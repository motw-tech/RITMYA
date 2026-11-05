import Link from "next/link";
import { Empty, PageTitle } from "@/components/app/ui";
import { FilterPills, Pagination, pageRange, redirectPastEnd } from "@/components/app/Pagination";
import { fetchAll } from "@/lib/paginate";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { CAMPAIGN_STATUS, CAMPAIGN_STATUSES } from "@/lib/org-types";
import { formatEur } from "@/lib/pricing";
import { must, mustCount } from "@/lib/must";
import { z } from "@/lib/validation";
import type { CampaignStatus } from "@/lib/database.types";
import { CampaignRowActions } from "./CampaignForms";
import { hasPermission } from "@/lib/admin-permissions";

const filters = z.object({
  estado: z.enum(["all", "open", ...CAMPAIGN_STATUSES] as [string, ...string[]]).catch("all"),
  org: z.string().uuid().optional().catch(undefined),
  q: z.string().trim().max(80).catch(""),
  pagina: z.string().optional(),
});

/** Campañas con búsqueda, filtros por estado y organización y paginación; conteos en SQL (#184, #188, #189). */
export default async function AdminCampaigns({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireRole("admin");
  const canManage = hasPermission(s.profile, "platform.manage");
  const f = filters.parse({ q: "", ...(await searchParams) });
  const { page, from, to, size } = pageRange(f.pagina);
  const admin = createAdminClient();
  let q = admin.from("campaigns").select("*", { count: "exact" }).order("created_at", { ascending: false }).range(from, to);
  if (f.estado === "open") q = q.in("status", ["pending_approval", "approved", "active", "paused"]);
  else if (f.estado !== "all") q = q.eq("status", f.estado as CampaignStatus);
  if (f.org) q = q.eq("org_id", f.org);
  if (f.q) {
    const t = f.q.replace(/[%_,()]/g, " ");
    q = q.or(`name.ilike.%${t}%,artist_name.ilike.%${t}%,song_title.ilike.%${t}%`);
  }
  const params = { estado: f.estado, org: f.org, q: f.q || undefined };
  // Todas las organizaciones (id y nombre) para el filtro y la columna, sin el corte silencioso de 1000 filas.
  const [res, orgs] = await Promise.all([q, fetchAll((a, b) => admin.from("organizations").select("id, name").order("name").order("id").range(a, b))]);
  redirectPastEnd(res, { page, size, base: "/app/admin/campanas", params });
  const { rows: campaigns, count } = mustCount(res, "campañas");
  const orgName = new Map(orgs.map((o) => [o.id, o.name]));
  const stats = campaigns.length ? must(await admin.rpc("admin_campaign_stats", { p_ids: campaigns.map((c) => c.id) }), "propuestas por campaña") ?? [] : [];
  const byCampaign = new Map(stats.map((s) => [s.campaign_id, s]));

  return (
    <>
      <PageTitle title="Campañas" intro="Las creas tú para una organización; su equipo la aprueba desde su panel y los creadores se apuntan desde el suyo." actions={canManage ? <Link href="/app/admin/campanas/nueva" className="btn-primary">+ Nueva campaña</Link> : undefined} />
      <div className="mb-4 space-y-2">
        <FilterPills base="/app/admin/campanas" params={params} name="estado" value={f.estado} options={[["all", "Todas"], ["open", "Abiertas"], ...CAMPAIGN_STATUSES.map((s) => [s, CAMPAIGN_STATUS[s].label] as [string, string])]} label="Estado de la campaña" />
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
        <Empty title={f.q || f.org || f.estado !== "all" ? "Ninguna campaña con estos filtros" : "Todavía no hay campañas"} text={f.q || f.org || f.estado !== "all" ? undefined : "Crea la primera para un artista o sello."} />
      ) : (
        <div className="overflow-x-auto rounded-[var(--radius-card)] border border-border bg-surface">
          <table className="w-full text-sm">
            <thead className="bg-background text-left text-xs uppercase tracking-wide text-muted">
              <tr><th className="px-4 py-3">Campaña</th><th className="px-4 py-3">Organización</th><th className="px-4 py-3 text-right">Presupuesto</th><th className="px-4 py-3 text-right">Apuntados</th><th className="px-4 py-3">Fechas</th><th className="px-4 py-3">Estado</th><th className="px-4 py-3"><span className="sr-only">Acciones</span></th></tr>
            </thead>
            <tbody className="divide-y divide-border">
              {campaigns.map((c) => {
                const st = byCampaign.get(c.id);
                return (
                  <tr key={c.id} className="hover:bg-background/60">
                    <td className="px-4 py-3">
                      <Link href={`/app/admin/campanas/${c.id}`} className="font-medium text-brand hover:underline">{c.name}</Link>
                      <div className="text-xs text-muted">{[c.artist_name, c.song_title].filter(Boolean).join(" – ")}</div>
                    </td>
                    <td className="px-4 py-3"><Link href={`/app/admin/artistas/${c.org_id}`} className="hover:underline">{orgName.get(c.org_id) ?? "—"}</Link></td>
                    <td className="px-4 py-3 text-right">{c.budget_cents ? formatEur(c.budget_cents) : "—"}</td>
                    <td className="px-4 py-3 text-right">
                      {st?.accepted ?? 0} <span className="text-xs text-muted">/ {st?.applications ?? 0}</span>
                      {st?.requested ? <div className="text-[11px] text-warn">{st.requested} por decidir</div> : null}
                      {st?.videos_submitted ? <div className="text-[11px] text-warn">{st.videos_submitted} vídeo(s) en revisión</div> : null}
                    </td>
                    <td className="px-4 py-3 text-xs text-muted">{c.start_date ?? "—"} → {c.end_date ?? "—"}</td>
                    <td className="px-4 py-3"><span className={`badge ${CAMPAIGN_STATUS[c.status].light}`}>{CAMPAIGN_STATUS[c.status].label}</span></td>
                    <td className="px-2 py-3">{canManage && <CampaignRowActions id={c.id} name={c.name} status={c.status} />}</td>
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
