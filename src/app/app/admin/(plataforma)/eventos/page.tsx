import Link from "next/link";
import { Card, Empty, PageTitle } from "@/components/app/ui";
import { FilterPills, Pagination, pageRange, redirectPastEnd } from "@/components/app/Pagination";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { hasPermission } from "@/lib/admin-permissions";
import { must, mustCount } from "@/lib/must";
import { fetchAll } from "@/lib/paginate";
import { formatDateTimeEs } from "@/lib/dates";
import { acceptedByEvent } from "@/lib/event-flow";
import { EVENT_STATUS, EVENT_STATUSES, eventKindLabel } from "@/lib/events";
import { z } from "@/lib/validation";
import type { EventStatus } from "@/lib/database.types";
import { EventReviewButtons } from "./EventAdminButtons";

const filters = z.object({
  estado: z.enum(["all", ...EVENT_STATUSES] as [string, ...string[]]).catch("all"),
  q: z.string().trim().max(80).catch(""),
  pagina: z.string().optional(),
});

/** Eventos y conciertos de las organizaciones: los que esperan revisión arriba y la lista completa con filtros. */
export default async function AdminEvents({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireRole("admin");
  const canManage = hasPermission(s.profile, "platform.manage");
  const f = filters.parse({ q: "", ...(await searchParams) });
  const { page, from, to, size } = pageRange(f.pagina);
  const admin = createAdminClient();
  let q = admin.from("events").select("id, org_id, title, kind, city, starts_at, spots, status", { count: "exact" }).order("created_at", { ascending: false }).order("id").range(from, to);
  if (f.estado !== "all") q = q.eq("status", f.estado as EventStatus);
  if (f.q) {
    const t = f.q.replace(/[%_,()]/g, " ");
    q = q.or(`title.ilike.%${t}%,city.ilike.%${t}%`);
  }
  const params = { estado: f.estado, q: f.q || undefined };
  const [res, reviewRes, orgs] = await Promise.all([
    q,
    admin.from("events").select("id, org_id, title, city, starts_at, submitted_at").eq("status", "pending_review").order("submitted_at", { ascending: true }).limit(30),
    fetchAll((a, b) => admin.from("organizations").select("id, name").order("name").order("id").range(a, b)),
  ]);
  redirectPastEnd(res, { page, size, base: "/app/admin/eventos", params });
  const { rows: events, count } = mustCount(res, "eventos");
  const inReview = must(reviewRes, "eventos en revisión") ?? [];
  const orgName = new Map(orgs.map((o) => [o.id, o.name]));
  const taken = await acceptedByEvent(events.map((e) => e.id));

  return (
    <>
      <PageTitle title="Eventos" intro="Grabaciones, conciertos y experiencias que proponen las organizaciones. Sin pago: los creadores ganan la experiencia. Los revisas y los publicas como las campañas." />
      {inReview.length > 0 && (
        <Card title={`Para revisar y publicar (${inReview.length})`} className="mb-6">
          <ul className="divide-y divide-border text-sm">
            {inReview.map((e) => (
              <li key={e.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <Link href={`/app/admin/eventos/${e.id}`} className="font-medium text-brand hover:underline">{e.title}</Link>
                  <p className="text-xs text-muted">{orgName.get(e.org_id) ?? "Organización"} · {e.city} · {formatDateTimeEs(e.starts_at)} · enviado {formatDateTimeEs(e.submitted_at)}</p>
                </div>
                {canManage && <EventReviewButtons id={e.id} />}
              </li>
            ))}
          </ul>
        </Card>
      )}
      <div className="mb-4 space-y-2">
        <FilterPills base="/app/admin/eventos" params={params} name="estado" value={f.estado} options={[["all", "Todos"], ...EVENT_STATUSES.map((st) => [st, EVENT_STATUS[st].label] as [string, string])]} label="Estado del evento" />
        <form className="flex flex-wrap gap-2" role="search">
          <input type="hidden" name="estado" value={f.estado} />
          <label className="sr-only" htmlFor="buscar-evento">Buscar eventos</label>
          <input id="buscar-evento" className="input max-w-64" name="q" defaultValue={f.q} placeholder="Título o ciudad" />
          <button className="btn-secondary">Filtrar</button>
        </form>
      </div>
      {!events.length ? (
        <Empty title={f.q || f.estado !== "all" ? "Ningún evento con estos filtros" : "Todavía no hay eventos"} text={f.q || f.estado !== "all" ? undefined : "Las organizaciones los crean desde su panel."} />
      ) : (
        <div className="overflow-x-auto rounded-[var(--radius-card)] border border-border bg-surface">
          <table className="w-full text-sm">
            <thead className="bg-background text-left text-xs uppercase tracking-wide text-muted">
              <tr><th className="px-4 py-3">Evento</th><th className="px-4 py-3">Organización</th><th className="px-4 py-3">Fecha</th><th className="px-4 py-3 text-right">Plazas</th><th className="px-4 py-3">Estado</th></tr>
            </thead>
            <tbody className="divide-y divide-border">
              {events.map((e) => (
                <tr key={e.id} className="hover:bg-background/60">
                  <td className="px-4 py-3">
                    <Link href={`/app/admin/eventos/${e.id}`} className="font-medium text-brand hover:underline">{e.title}</Link>
                    <div className="text-xs text-muted">{eventKindLabel(e.kind)} · {e.city}</div>
                  </td>
                  <td className="px-4 py-3"><Link href={`/app/admin/artistas/${e.org_id}`} className="hover:underline">{orgName.get(e.org_id) ?? "—"}</Link></td>
                  <td className="px-4 py-3 text-xs">{formatDateTimeEs(e.starts_at)}</td>
                  <td className="px-4 py-3 text-right">{taken.get(e.id) ?? 0} / {e.spots}</td>
                  <td className="px-4 py-3"><span className={`badge ${EVENT_STATUS[e.status].light}`}>{EVENT_STATUS[e.status].label}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Pagination base="/app/admin/eventos" params={params} page={page} size={size} total={count} shown={events.length} label="eventos" />
    </>
  );
}
