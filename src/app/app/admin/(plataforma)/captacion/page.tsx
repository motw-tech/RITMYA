import { Card, Empty, PageTitle, StatStrip } from "@/components/app/ui";
import { FilterPills, Pagination, pageRange, redirectPastEnd } from "@/components/app/Pagination";
import { requireRole } from "@/lib/auth";
import { hasPermission } from "@/lib/admin-permissions";
import { createAdminClient } from "@/lib/supabase/admin";
import { readOutreach } from "@/lib/config";
import { outreachFromStatus } from "@/lib/email";
import { sentToday } from "@/lib/outreach";
import { DEFAULT_OUTREACH } from "@/lib/outreach-defaults";
import { formatDateEs, formatDateTimeEs } from "@/lib/dates";
import { formatNumber } from "@/lib/pricing";
import { mustCount } from "@/lib/must";
import { z } from "@/lib/validation";
import { LeadActions, OutreachConfigForm, RunButtons, SearchForm, SearchRowActions, SeedForm, SeedRowActions, SuppressionForm } from "./OutreachForms";

const STATUS: Record<string, { label: string; tone: string }> = {
  new: { label: "En cola", tone: "bg-brand-soft text-brand" },
  no_email: { label: "Sin email", tone: "bg-background text-muted" },
  sent: { label: "Escrito", tone: "bg-warn/15 text-warn" },
  followed_up: { label: "Recordado", tone: "bg-warn/15 text-warn" },
  replied: { label: "Respondió", tone: "bg-ok/15 text-ok" },
  signed_up: { label: "Registrado", tone: "bg-ok/15 text-ok" },
  unsubscribed: { label: "Baja", tone: "bg-danger/15 text-danger" },
  bounced: { label: "Rebotó", tone: "bg-danger/15 text-danger" },
  excluded: { label: "Excluido", tone: "bg-background text-muted" },
};

const SOURCE: Record<string, string> = { following: "Seguido", related: "Relacionado", mention: "Mencionado", search: "Búsqueda", manual: "A mano" };

const filters = z.object({
  estado: z.enum(["all", "new", "sent", "followed_up", "replied", "signed_up", "unsubscribed", "bounced", "no_email", "excluded"]).catch("all"),
  q: z.string().trim().max(80).catch(""),
  pagina: z.string().optional(),
});

/** Agente de captación: configuración, búsquedas en TikTok y contactos con su estado. */
const LEAD_STATUSES = ["new", "no_email", "sent", "followed_up", "replied", "signed_up", "unsubscribed", "bounced", "excluded"] as const;

export default async function AdminOutreach({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireRole("admin");
  const canManage = hasPermission(s.profile, "platform.manage");
  const canEdit = hasPermission(s.profile, "config.edit");
  const f = filters.parse({ q: "", ...(await searchParams) });
  const { page, from, to, size } = pageRange(f.pagina, 25);
  const admin = createAdminClient();
  const [cfg, fromStatus, today, { data: searches }, { data: seeds }, counts] = await Promise.all([
    readOutreach(),
    Promise.resolve(outreachFromStatus()),
    sentToday().catch(() => 0),
    admin.from("outreach_searches").select("*").order("created_at"),
    admin.from("outreach_seeds").select("*").order("created_at"),
    // Un recuento por estado (count, sin descargar filas): leyendo las filas, PostgREST corta a 1000 (auditoría 15/11/2026).
    // Los registros nuevos los marca la tarea diaria o el botón «Registros», no cada visita a la página.
    Promise.all(LEAD_STATUSES.map((st) => admin.from("outreach_leads").select("id", { count: "exact", head: true }).eq("status", st).then((r) => [st, r.count ?? 0] as const))),
  ]);
  const byStatus: Record<string, number> = Object.fromEntries(counts);
  const n = (k: string) => byStatus[k] ?? 0;
  const contacted = n("sent") + n("followed_up") + n("replied") + n("signed_up") + n("unsubscribed");
  const outreach = cfg.ok ? cfg.outreach : DEFAULT_OUTREACH;
  const seedHandle = (id: string) => seeds?.find((x) => x.id === id)?.handle ?? "?";

  let q = admin.from("outreach_leads").select("*", { count: "exact" }).order("followers", { ascending: false, nullsFirst: false }).order("created_at", { ascending: false }).range(from, to);
  if (f.estado !== "all") q = q.eq("status", f.estado);
  if (f.q) {
    const t = f.q.replace(/[%_,()]/g, " ");
    q = q.or(`handle.ilike.%${t}%,display_name.ilike.%${t}%,email.ilike.%${t}%`);
  }
  const res = await q;
  const params = { estado: f.estado, q: f.q || undefined };
  redirectPastEnd(res, { page, size, base: "/app/admin/captacion", params });
  const { rows, count } = mustCount(res, "captación");
  const { count: suppressed } = await admin.from("outreach_suppressions").select("email", { count: "exact", head: true });

  return (
    <>
      <PageTitle
        title="Captación de creadores"
        intro="Creadores encontrados en TikTok y los correos que les escribimos."
        meta={[
          { label: "Agente", value: outreach.enabled ? <span className="text-ok">Encendido</span> : <span className="text-muted">Apagado</span> },
          { label: "Hoy", value: `${today} / ${outreach.daily_limit} correos` },
          { label: "Remitente", value: <span className={fromStatus.ok && /EMAIL_OUTREACH_FROM/.test(fromStatus.detail) ? "" : "text-warn"} title={fromStatus.detail}>{fromStatus.from}</span> },
        ]}
      />
      {!/EMAIL_OUTREACH_FROM/.test(fromStatus.detail) && (
        <p className="mb-4 rounded-[var(--radius-card)] border border-warn/40 bg-warn/10 px-4 py-3 text-sm">
          <strong>Remitente propio pendiente.</strong> {fromStatus.detail} Añade en Resend un subdominio (p. ej. <code>contacto.ritmya.com</code>), pon sus registros DNS y crea en Vercel la variable <code>EMAIL_OUTREACH_FROM</code> (p. ej. <code>Martín de Ritmya &lt;martin@contacto.ritmya.com&gt;</code>). Hasta entonces los correos saldrían con el remitente de la plataforma.
        </p>
      )}
      {!cfg.ok && <p className="mb-4 rounded-[var(--radius-card)] border border-danger/40 bg-danger/10 px-4 py-3 text-sm text-danger">No se ha podido leer la configuración: {cfg.error}. Se muestran los valores por defecto y el guardado está desactivado.</p>}

      <StatStrip
        className="mb-6"
        items={[
          { label: "Encontrados", value: formatNumber(Object.values(byStatus).reduce((a, b) => a + b, 0)), hint: `${formatNumber(n("no_email"))} sin email` },
          { label: "En cola", value: formatNumber(n("new")), hint: "Con email, sin escribir" },
          { label: "Contactados", value: formatNumber(contacted), hint: `${formatNumber(n("followed_up"))} con recordatorio` },
          { label: "Registrados", value: formatNumber(n("signed_up")), hint: contacted ? `${Math.round((n("signed_up") / contacted) * 100)} % de los contactados` : "—" },
          { label: "Bajas y rebotes", value: formatNumber(n("unsubscribed") + n("bounced")), hint: `${formatNumber(suppressed ?? 0)} en la lista de exclusión`, danger: contacted > 20 && (n("unsubscribed") + n("bounced")) / contacted > 0.05 },
        ]}
      />

      <Card title="Acciones" className="mb-6">
        <RunButtons canManage={canManage} enabled={outreach.enabled} />
        <p className="mt-2 text-xs text-muted">La tarea programada hace lo mismo cada día a las 10:15 (hora de Madrid): cruza registros, envía los correos del día, explora una semilla pendiente y lanza las búsquedas activas.</p>
      </Card>

      <Card title="Creadores semilla" className="mb-6">
        <p className="mb-3 text-xs text-muted">Añade creadores que encajen (los tuyos, los que ya trabajan con artistas, los que te gustaría tener). De cada uno se explora a quién sigue, a quién menciona en sus vídeos, los creadores de los vídeos que TikTok relaciona con los suyos y sus hashtags más usados. Los que se registran pasan a ser semilla solos.</p>
        <SeedForm canManage={canManage} />
        {seeds?.length ? (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs uppercase tracking-wide text-muted"><tr><th className="py-2">Semilla</th><th className="py-2 text-right">Seguidores</th><th className="py-2">Última exploración</th><th className="py-2 text-right">Contactos</th><th className="py-2" /></tr></thead>
              <tbody className="divide-y divide-border">
                {seeds.map((x) => (
                  <tr key={x.id} className={x.active ? "" : "opacity-60"}>
                    <td className="py-2">
                      <a href={`https://www.tiktok.com/@${x.handle}`} target="_blank" rel="noreferrer" className="font-medium hover:underline">@{x.handle}</a>
                      {x.source === "signup" && <span className="badge ml-2 bg-ok/15 text-ok">Registrado</span>}
                      {!x.active && <span className="badge ml-2">Pausada</span>}
                      <span className="block text-xs text-muted">{x.display_name ?? ""}</span>
                      {x.last_error && <span className="block text-xs text-danger">{x.last_error}</span>}
                    </td>
                    <td className="py-2 text-right tabular-nums">{formatNumber(x.followers)}</td>
                    <td className="py-2 text-xs text-muted">{x.last_run_at ? `${formatDateTimeEs(x.last_run_at)} · ${x.last_found} perfiles relacionados` : "Pendiente"}</td>
                    <td className="py-2 text-right tabular-nums">{x.total_found}</td>
                    <td className="py-2"><SeedRowActions id={x.id} active={x.active} canManage={canManage} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="mt-3 text-sm text-muted">Todavía no hay semillas. Empieza por 3–5 creadores que sean justo el perfil que buscas.</p>
        )}
      </Card>

      <Card title="Búsquedas en TikTok" className="mb-6">
        <p className="mb-3 text-xs text-muted">Cada búsqueda trae vídeos y, de cada vídeo, su autor. Un hashtag concreto (cantante, cover, musicaurbana) funciona mejor que uno genérico (fyp). Los creadores que ya estaban no se duplican.</p>
        <SearchForm canManage={canManage} />
        {searches?.length ? (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs uppercase tracking-wide text-muted"><tr><th className="py-2">Búsqueda</th><th className="py-2">Por pasada</th><th className="py-2">Última vez</th><th className="py-2 text-right">Encontrados</th><th className="py-2" /></tr></thead>
              <tbody className="divide-y divide-border">
                {searches.map((x) => (
                  <tr key={x.id} className={x.active ? "" : "opacity-60"}>
                    <td className="py-2"><span className="font-medium">{x.kind === "hashtag" ? `#${x.query}` : `«${x.query}»`}</span>{x.seed_id && <span className="badge ml-2" title="Añadida al explorar una semilla">de semilla</span>}{!x.active && <span className="badge ml-2">Pausada</span>}{x.last_error && <span className="block text-xs text-danger">{x.last_error}</span>}</td>
                    <td className="py-2 text-xs text-muted">{x.results_per_run} vídeos</td>
                    <td className="py-2 text-xs text-muted">{x.last_run_at ? `${formatDateTimeEs(x.last_run_at)} · ${x.last_found} en resultados` : "Nunca"}</td>
                    <td className="py-2 text-right tabular-nums">{x.total_found}</td>
                    <td className="py-2"><SearchRowActions id={x.id} active={x.active} canManage={canManage} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="mt-3 text-sm text-muted">Todavía no hay búsquedas. Añade dos o tres hashtags de tu nicho para empezar.</p>
        )}
      </Card>

      <Card title="Contactos" className="mb-6">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <FilterPills base="/app/admin/captacion" params={params} name="estado" value={f.estado} label="Estado" options={[["all", "Todos"], ["new", "En cola"], ["sent", "Escritos"], ["followed_up", "Recordados"], ["replied", "Respondieron"], ["signed_up", "Registrados"], ["unsubscribed", "Bajas"], ["bounced", "Rebotes"], ["no_email", "Sin email"], ["excluded", "Excluidos"]]} />
          <form className="flex w-full gap-2 sm:ml-auto sm:w-auto" role="search">
            <input type="hidden" name="estado" value={f.estado} />
            <label className="sr-only" htmlFor="buscar-contacto">Buscar contactos</label>
            <input id="buscar-contacto" className="input sm:max-w-64" name="q" defaultValue={f.q} placeholder="Usuario, nombre o email" />
            <button className="btn-secondary">Buscar</button>
          </form>
        </div>
        {!rows.length ? (
          <Empty title={f.q || f.estado !== "all" ? "Ningún contacto con estos filtros" : "Todavía no hay contactos"} text={f.q || f.estado !== "all" ? undefined : "Añade una búsqueda y pulsa «Buscar creadores ahora»."} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs uppercase tracking-wide text-muted"><tr><th className="py-2">Creador</th><th className="py-2">Email</th><th className="py-2 text-right">Seguidores</th><th className="py-2 text-right">Mediana de views</th><th className="py-2">Estado</th><th className="py-2" /></tr></thead>
              <tbody className="divide-y divide-border">
                {rows.map((l) => {
                  const st = STATUS[l.status] ?? { label: l.status, tone: "" };
                  return (
                    <tr key={l.id} className="align-top hover:bg-background/60">
                      <td className="py-2">
                        <a href={`https://www.tiktok.com/@${l.handle}`} target="_blank" rel="noreferrer" className="font-medium hover:underline">@{l.handle}</a>
                        <span className="block max-w-72 truncate text-xs text-muted" title={l.bio ?? ""}>{l.display_name ?? ""}{l.region ? ` · ${l.region}` : ""}{l.bio ? ` · ${l.bio.replace(/\s+/g, " ").slice(0, 80)}` : ""}</span>
                        {l.seed_id && <span className="block text-[11px] text-muted">{SOURCE[l.source] ?? l.source} de @{seedHandle(l.seed_id)}</span>}
                      </td>
                      <td className="py-2 text-xs">
                        {l.email ?? <span className="text-muted">—</span>}
                        {/* Prueba de la base legal (pregunta 6 de Codex): de dónde salió el email y cuándo. */}
                        {l.email && l.email_found_at && <span className="block text-[11px] text-muted" title={l.legal_basis ?? undefined}>{l.email_source === "manual" ? "Añadido a mano" : "Publicado en su bio"} · visto el {formatDateEs(l.email_found_at)}</span>}
                      </td>
                      <td className="py-2 text-right tabular-nums">{formatNumber(l.followers)}</td>
                      <td className="py-2 text-right tabular-nums text-muted">{l.avg_views != null ? formatNumber(l.avg_views) : "—"}</td>
                      <td className="py-2">
                        <span className={`badge ${st.tone}`}>{st.label}</span>
                        <span className="block text-[11px] text-muted">
                          {l.status === "sent" && l.sent_at ? `Escrito ${formatDateEs(l.sent_at)}${l.follow_up_at ? ` · recordatorio ${formatDateEs(l.follow_up_at)}` : ""}` : ""}
                          {l.status === "followed_up" && l.follow_up_sent_at ? `Recordado ${formatDateEs(l.follow_up_sent_at)}` : ""}
                          {l.status === "signed_up" && l.signed_up_at ? `Cuenta creada ${formatDateEs(l.signed_up_at)}` : ""}
                          {l.last_error ? <span className="text-danger">{l.last_error}</span> : ""}
                          {l.note ?? ""}
                        </span>
                      </td>
                      <td className="py-2"><LeadActions id={l.id} status={l.status} email={l.email} canManage={canManage} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <Pagination base="/app/admin/captacion" params={params} page={page} size={size} total={count} shown={rows.length} label="contactos" />
      </Card>

      <div className="grid gap-6 lg:grid-cols-[1fr_minmax(0,360px)]">
        <Card title="Agente y plantillas">
          <OutreachConfigForm initial={outreach} version={cfg.ok ? cfg.updatedAt : null} canEdit={canEdit && cfg.ok} />
        </Card>
        <Card title="Lista de exclusión">
          <p className="mb-3 text-xs text-muted">A estos emails no se les escribe nunca, aunque aparezcan en una búsqueda. Se añaden solos con cada baja y cada rebote; aquí puedes meter más a mano. {suppressed ?? 0} en la lista.</p>
          <SuppressionForm canManage={canManage} />
          <p className="mt-4 text-xs text-muted">
            <strong>Antes de encender el agente:</strong> remitente propio verificado en Resend (subdominio), límite bajo los primeros días, y plantillas que hablen de la persona y su contenido. En España, un email comercial sin consentimiento previo es una infracción de la LSSI; escribir una propuesta profesional al email que el propio creador publica para colaboraciones es práctica habitual, pero el riesgo es tuyo: mantén el enlace de baja, respeta la lista y no insistas más de dos veces.
          </p>
        </Card>
      </div>
    </>
  );
}
