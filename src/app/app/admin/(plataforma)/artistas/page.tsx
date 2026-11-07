import Link from "next/link";
import { Empty, PageTitle } from "@/components/app/ui";
import { FilterPills, Pagination, pageRange, redirectPastEnd } from "@/components/app/Pagination";
import { requireRole } from "@/lib/auth";
import { hasPermission } from "@/lib/admin-permissions";
import { createAdminClient } from "@/lib/supabase/admin";
import { ORG_TYPES, orgTypeLabel } from "@/lib/org-types";
import { formatMoney } from "@/lib/pricing";
import { must, mustCount } from "@/lib/must";
import { z } from "@/lib/validation";
import type { OrgType } from "@/lib/database.types";
import { formatDateEs } from "@/lib/dates";

const filters = z.object({
  tipo: z.enum(["all", "artist", "label", "distributor", "manager", "brand"]).catch("all"),
  estado: z.enum(["all", "active", "paused"]).catch("all"),
  q: z.string().trim().max(80).catch(""),
  pagina: z.string().optional(),
});

/** Organizaciones con búsqueda, filtros, saldo y estado; los conteos salen de SQL (#184, #188, #189). */
export default async function AdminOrganizations({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireRole("admin");
  const canManage = hasPermission(s.profile, "platform.manage");
  const f = filters.parse({ q: "", ...(await searchParams) });
  const { page, from, to, size } = pageRange(f.pagina);
  const admin = createAdminClient();
  let q = admin.from("organizations").select("*", { count: "exact" }).order("created_at", { ascending: false }).range(from, to);
  if (f.tipo !== "all") q = q.eq("type", f.tipo as OrgType);
  if (f.estado !== "all") q = q.eq("status", f.estado);
  if (f.q) {
    const t = f.q.replace(/[%_,()]/g, " ");
    q = q.or(`name.ilike.%${t}%,contact_email.ilike.%${t}%,fiscal_name.ilike.%${t}%,fiscal_id.ilike.%${t}%`);
  }
  const res = await q;
  redirectPastEnd(res, { page, size, base: "/app/admin/artistas", params: { tipo: f.tipo, estado: f.estado, q: f.q || undefined } });
  const { rows: orgs, count } = mustCount(res, "organizaciones");
  const stats = orgs.length ? must(await admin.rpc("admin_org_stats", { p_ids: orgs.map((o) => o.id) }), "equipo y campañas") ?? [] : [];
  const byOrg = new Map(stats.map((x) => [x.org_id, x]));
  const params = { tipo: f.tipo, estado: f.estado, q: f.q || undefined };

  return (
    <>
      <PageTitle
        title="Artistas, sellos y distribuidoras"
        intro="Cada organización la das de alta tú y luego invitas a las personas de su equipo con un enlace. Desde su panel proponen campañas y eventos, que revisas y publicas tú."
        actions={canManage ? <Link href="/app/admin/artistas/nueva" className="btn-primary">+ Nueva organización</Link> : undefined}
      />
      <div className="mb-4 space-y-2">
        <FilterPills base="/app/admin/artistas" params={params} name="tipo" value={f.tipo} options={[["all", "Todas"], ...ORG_TYPES.map((t) => [t.value, t.label] as [string, string])]} label="Tipo de organización" />
        <div className="flex flex-wrap items-center gap-2">
          <FilterPills base="/app/admin/artistas" params={params} name="estado" value={f.estado} options={[["all", "Cualquier estado"], ["active", "Activas"], ["paused", "Pausadas"]]} label="Estado" />
          <form className="flex w-full gap-2 sm:ml-auto sm:w-auto" role="search">
            <input type="hidden" name="tipo" value={f.tipo} />
            <input type="hidden" name="estado" value={f.estado} />
            <label className="sr-only" htmlFor="buscar-org">Buscar organizaciones</label>
            <input id="buscar-org" className="input sm:max-w-64" name="q" defaultValue={f.q} placeholder="Nombre, email, razón social o CIF" />
            <button className="btn-secondary">Buscar</button>
          </form>
        </div>
      </div>
      {!orgs.length ? (
        f.q || f.tipo !== "all" || f.estado !== "all" ? <Empty title="Ninguna organización con estos filtros" /> : <Empty title="Todavía no hay organizaciones" text="Crea la primera: un artista, un sello o una distribuidora." />
      ) : (
        <div className="overflow-x-auto rounded-[var(--radius-card)] border border-border bg-surface">
          <table className="w-full text-sm">
            <thead className="bg-background text-left text-xs uppercase tracking-wide text-muted">
              <tr><th className="px-4 py-3">Organización</th><th className="px-4 py-3">Tipo</th><th className="px-4 py-3">Estado</th><th className="px-4 py-3 text-right">Saldo</th><th className="px-4 py-3 text-right">Equipo</th><th className="px-4 py-3 text-right">Campañas</th><th className="px-4 py-3">Contacto</th><th className="px-4 py-3">Alta</th></tr>
            </thead>
            <tbody className="divide-y divide-border">
              {orgs.map((o) => {
                const st = byOrg.get(o.id);
                return (
                  <tr key={o.id} className="hover:bg-background/60">
                    <td className="px-4 py-3"><Link href={`/app/admin/artistas/${o.id}`} className="font-medium text-brand hover:underline">{o.name}</Link></td>
                    <td className="px-4 py-3">{orgTypeLabel(o.type)}</td>
                    <td className="px-4 py-3">{o.review_status !== "approved" ? <span className={`badge ${o.review_status === "rejected" ? "bg-danger/15 text-danger" : "bg-warn/15 text-warn"}`}>{o.review_status === "rejected" ? "Rechazada" : "Por revisar"}</span> : <span className={`badge ${o.status === "active" ? "bg-ok/15 text-ok" : "bg-border text-muted"}`}>{o.status === "active" ? "Activa" : "Pausada"}</span>}</td>
                    <td className={`px-4 py-3 text-right font-medium ${Number(st?.balance_cents ?? 0) < 0 ? "text-danger" : ""}`}>{formatMoney(Number(st?.balance_cents ?? 0))}</td>
                    <td className="px-4 py-3 text-right">{st?.members ?? 0}</td>
                    <td className="px-4 py-3 text-right">{st?.campaigns ?? 0} <span className="text-xs text-muted">({st?.active_campaigns ?? 0} en marcha)</span></td>
                    <td className="px-4 py-3 text-xs text-muted">{o.contact_email ?? "—"}</td>
                    <td className="px-4 py-3 text-xs text-muted">{formatDateEs(o.created_at)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <Pagination base="/app/admin/artistas" params={params} page={page} size={size} total={count} shown={orgs.length} label="organizaciones" />
    </>
  );
}
