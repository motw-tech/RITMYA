import { Card, PageTitle } from "@/components/app/ui";
import { Pagination, pageRange, redirectPastEnd } from "@/components/app/Pagination";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { ACTION_PREFIXES, describeAction, fetchActivity, OBJECT_TYPES, objectTypeLabel, summarizeDetails } from "@/lib/activity";
import { must } from "@/lib/must";
import { z } from "@/lib/validation";
import { formatDateTimeSecondsEs } from "@/lib/dates";

const filtersSchema = z.object({
  actor: z.string().uuid().optional().catch(undefined),
  accion: z.string().regex(/^[a-z_.]{1,60}$/).optional().catch(undefined),
  tipo: z.string().regex(/^[a-z_]{1,40}$/).optional().catch(undefined),
  // Con punto: claves de config (public.hero, app.panel…), además de uuids.
  objeto: z.string().max(64).regex(/^[\w.-]+$/).optional().catch(undefined),
  creador: z.string().uuid().optional().catch(undefined),
  desde: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().catch(undefined),
  hasta: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().catch(undefined),
  pagina: z.string().optional(),
});

/** Registro de actividad con filtros y paginación (#180). */
export default async function ActivityPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireRole("admin");
  const f = filtersSchema.parse(await searchParams);
  const { page, from, to, size } = pageRange(f.pagina);
  const admin = createAdminClient();
  const [{ rows, count, actors }, admins] = await Promise.all([
    fetchActivity({ actor: f.actor, action: f.accion, type: f.tipo, object: f.objeto, creatorId: f.creador, from: f.desde, to: f.hasta }, { from, to }),
    admin.from("profiles").select("id, full_name").eq("role", "admin").order("full_name").then((r) => must(r, "admins")),
  ]);
  const params = { actor: f.actor, accion: f.accion, tipo: f.tipo, objeto: f.objeto, creador: f.creador, desde: f.desde, hasta: f.hasta };
  redirectPastEnd({ data: rows, error: null, count }, { page, size, base: "/app/admin/actividad", params });

  return (
    <>
      <PageTitle title="Actividad" intro="Quién hizo qué y cuándo: aprobaciones, cobros, cambios de comisiones, enlaces de acceso, consultas de documentos privados… Cada ficha tiene además su propio historial." />
      <Card className="mb-6">
        <form className="grid grid-cols-1 gap-3 sm:grid-cols-3 lg:grid-cols-6" aria-label="Filtros">
          <div>
            <label className="label" htmlFor="f-actor">Quién</label>
            <select id="f-actor" name="actor" className="input" defaultValue={f.actor ?? ""}>
              <option value="">Cualquiera</option>
              {(admins ?? []).map((a) => (<option key={a.id} value={a.id}>{a.full_name || a.id.slice(0, 8)}</option>))}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="f-accion">Tipo de acción</label>
            <select id="f-accion" name="accion" className="input" defaultValue={f.accion ?? ""}>
              {ACTION_PREFIXES.map(([v, l]) => (<option key={v} value={v}>{l}</option>))}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="f-tipo">Sobre</label>
            <select id="f-tipo" name="tipo" className="input" defaultValue={f.tipo ?? ""}>
              <option value="">Cualquier cosa</option>
              {OBJECT_TYPES.map(([v, l]) => (<option key={v} value={v}>{l}</option>))}
            </select>
          </div>
          {f.creador ? (
            // Filtro por creador (desde su ficha): campo propio para no perderlo al volver a filtrar; incluye lo que lo menciona.
            <div>
              <label className="label" htmlFor="f-creador">Creador (id)</label>
              <input id="f-creador" name="creador" className="input" defaultValue={f.creador} placeholder="uuid" />
            </div>
          ) : (
            <div>
              <label className="label" htmlFor="f-objeto">Id del objeto</label>
              <input id="f-objeto" name="objeto" className="input" defaultValue={f.objeto ?? ""} placeholder="uuid o clave (public.hero)" />
            </div>
          )}
          <div>
            <label className="label" htmlFor="f-desde">Desde</label>
            <input id="f-desde" name="desde" type="date" className="input" defaultValue={f.desde ?? ""} />
          </div>
          <div>
            <label className="label" htmlFor="f-hasta">Hasta</label>
            <input id="f-hasta" name="hasta" type="date" className="input" defaultValue={f.hasta ?? ""} />
          </div>
          <div className="flex gap-2 sm:col-span-3 lg:col-span-6">
            <button className="btn-primary">Filtrar</button>
            <a href="/app/admin/actividad" className="btn-ghost">Quitar filtros</a>
          </div>
        </form>
      </Card>

      {rows.length ? (
        <div className="overflow-x-auto rounded-[var(--radius-card)] border border-border bg-surface">
          <table className="w-full text-sm">
            <thead className="bg-background text-left text-xs uppercase tracking-wide text-muted">
              <tr><th className="px-4 py-2">Cuándo</th><th className="px-4 py-2">Quién</th><th className="px-4 py-2">Qué</th><th className="px-4 py-2">Sobre</th><th className="px-4 py-2">Detalle</th></tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.map((r) => (
                <tr key={r.id} className="align-top">
                  <td className="whitespace-nowrap px-4 py-2 text-xs text-muted">{formatDateTimeSecondsEs(r.created_at)}</td>
                  <td className="px-4 py-2 text-xs">{r.actor_id ? actors.get(r.actor_id) ?? "usuario borrado" : "sistema"}</td>
                  <td className="px-4 py-2"><span className="font-medium" title={r.action}>{describeAction(r.action)}</span></td>
                  <td className="px-4 py-2 text-xs">
                    {objectTypeLabel(r.object_type)}
                    {r.object_id && <div className="font-mono text-[11px] text-muted">{objectLink(r.object_type, r.object_id)}</div>}
                  </td>
                  <td className="max-w-md break-words px-4 py-2 text-xs text-muted">
                    {summarizeDetails(r.details)}
                    {/* Los datos completos, para quien audita, sin ocupar la tabla (#434). */}
                    {r.details != null && (
                      <details className="mt-1">
                        <summary className="cursor-pointer text-[11px]">ver datos</summary>
                        <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap rounded bg-background p-2 font-mono text-[11px]">{r.action}{"\n"}{JSON.stringify(r.details, null, 2)}</pre>
                      </details>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Card><p className="text-sm text-muted">No hay actividad con estos filtros.</p></Card>
      )}
      <Pagination base="/app/admin/actividad" params={params} page={page} size={size} total={count} shown={rows.length} label="entradas" />
    </>
  );
}

function objectLink(type: string | null, id: string) {
  const href = type === "creator" ? `/app/admin/creadores/${id}` : type === "organization" ? `/app/admin/artistas/${id}` : type === "campaign" ? `/app/admin/campanas/${id}` : null;
  return href ? <a href={href} className="text-brand hover:underline">{id.slice(0, 8)}…</a> : <span title={id}>{id.slice(0, 8)}…</span>;
}
