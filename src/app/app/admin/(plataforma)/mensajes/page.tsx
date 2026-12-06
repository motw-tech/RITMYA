import { Card, Empty, PageTitle } from "@/components/app/ui";
import { FilterPills, Pagination, pageRange, redirectPastEnd } from "@/components/app/Pagination";
import { requireRole } from "@/lib/auth";
import { hasPermission } from "@/lib/admin-permissions";
import { createAdminClient } from "@/lib/supabase/admin";
import { must, mustCount } from "@/lib/must";
import { z } from "@/lib/validation";
import type { ContactReply } from "@/lib/database.types";
import { HandledButton, InviteFromMessage, ReplyForm } from "./MessageForms";
import { formatDateTimeEs } from "@/lib/dates";
import { ADMIN_STATUS_TEXT, incidentStatus } from "@/lib/incidents";
import Link from "next/link";

const KINDS: [string, string][] = [["", "Todos los tipos"], ["creador", "Creador"], ["artista", "Artista"], ["sello", "Sello"], ["marca", "Marca"], ["otro", "Otro"], ["invitar al equipo", "Invitar al equipo"], ["panel", "Desde el panel"]];

const filters = z.object({
  estado: z.enum(["pendientes", "gestionados", "todos"]).catch("pendientes"),
  tipo: z.string().max(40).optional().catch(undefined),
  q: z.string().trim().max(80).catch(""),
  pagina: z.string().optional(),
});

/** Mensajes de contacto: filtros, búsqueda, respuesta desde el admin, quién lo gestionó y reabrir (#177, #184, #188). */
export default async function AdminMessages({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireRole("admin");
  const canManage = hasPermission(s.profile, "platform.manage");
  const f = filters.parse({ q: "", ...(await searchParams) });
  const { page, from, to, size } = pageRange(f.pagina, 30);
  const admin = createAdminClient();
  let q = admin.from("contact_messages").select("*", { count: "exact" }).order("created_at", { ascending: false }).range(from, to);
  if (f.estado === "pendientes") q = q.eq("handled", false);
  else if (f.estado === "gestionados") q = q.eq("handled", true);
  if (f.tipo === "panel") q = q.like("kind", "panel:%");
  else if (f.tipo) q = q.eq("kind", f.tipo);
  if (f.q) {
    const t = f.q.replace(/[%_,()]/g, " ");
    q = q.or(`name.ilike.%${t}%,email.ilike.%${t}%,message.ilike.%${t}%`);
  }
  const res = await q;
  redirectPastEnd(res, { page, size, base: "/app/admin/mensajes", params: { estado: f.estado, tipo: f.tipo, q: f.q || undefined } });
  const { rows: msgs, count } = mustCount(res, "mensajes");
  const ids = msgs.map((m) => m.id);
  const replies = ids.length ? must(await admin.from("contact_replies").select("*").in("message_id", ids).order("created_at"), "respuestas") ?? [] : [];
  const byMessage = new Map<string, ContactReply[]>();
  for (const r of replies) byMessage.set(r.message_id, [...(byMessage.get(r.message_id) ?? []), r]);
  const people = [...new Set([...msgs.map((m) => m.handled_by), ...replies.map((r) => r.author_id)].filter((x): x is string => !!x))];
  const names = new Map(people.length ? (must(await admin.from("profiles").select("id, full_name").in("id", people), "admins") ?? []).map((p) => [p.id, p.full_name || "admin"]) : []);
  const params = { estado: f.estado, tipo: f.tipo, q: f.q || undefined };

  return (
    <>
      <PageTitle title="Mensajes de contacto" intro="Responde desde aquí: la respuesta se guarda y el mensaje queda respondido, con quién y cuándo. Las incidencias que abren los creadores desde su panel ven la respuesta allí (Ayuda → Tus incidencias)." />
      <div className="mb-4 space-y-2">
        <FilterPills base="/app/admin/mensajes" params={params} name="estado" value={f.estado} options={[["pendientes", "Pendientes"], ["gestionados", "Gestionados"], ["todos", "Todos"]]} label="Estado de los mensajes" />
        <form className="flex flex-wrap gap-2" role="search">
          <input type="hidden" name="estado" value={f.estado} />
          <label className="sr-only" htmlFor="m-tipo">Tipo</label>
          <select id="m-tipo" name="tipo" className="input max-w-52" defaultValue={f.tipo ?? ""}>
            {KINDS.map(([v, l]) => (<option key={v} value={v}>{l}</option>))}
          </select>
          <label className="sr-only" htmlFor="m-q">Buscar en los mensajes</label>
          <input id="m-q" name="q" className="input max-w-64" defaultValue={f.q} placeholder="Nombre, email o texto" />
          <button className="btn-secondary">Filtrar</button>
        </form>
      </div>
      {!msgs.length ? (
        <Empty title={f.estado === "pendientes" && !f.q && !f.tipo ? "No hay mensajes pendientes" : "Ningún mensaje con estos filtros"} />
      ) : (
        <ul className="space-y-3">
          {msgs.map((m) => {
            const team = m.kind === "invitar al equipo" ? /dar acceso a (.+?) \(/.exec(m.message)?.[1] : null;
            return (
              <li key={m.id}>
                <Card className={m.handled ? "opacity-80" : ""}>
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <p className="min-w-0 font-medium [overflow-wrap:anywhere]">
                      {m.name} <span className="text-muted">· {m.email} · {m.kind}</span>
                      {m.user_id && <> · <Link href={`/app/admin/creadores/${m.user_id}`} className="text-xs font-semibold text-brand-ink hover:underline">ver su ficha</Link></>}
                    </p>
                    <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${incidentStatus(m.status) === "open" ? "bg-warn/15 text-warn" : incidentStatus(m.status) === "answered" ? "bg-ok/15 text-ok" : "bg-foreground/10 text-muted"}`}>{ADMIN_STATUS_TEXT[incidentStatus(m.status)]}</span>
                    <span className="text-xs text-muted">{formatDateTimeEs(m.created_at)}</span>
                  </div>
                  <p className="mt-2 whitespace-pre-wrap break-words text-sm">{m.message}</p>
                  {(byMessage.get(m.id) ?? []).map((r) => (
                    <div key={r.id} className="mt-3 rounded-lg border border-border bg-background px-3 py-2 text-sm">
                      <p className="text-xs text-muted">Respuesta de {r.author_id ? names.get(r.author_id) ?? "admin" : "admin"} · {formatDateTimeEs(r.created_at)}{r.email_status !== "sent" ? ` · correo NO enviado${r.email_error ? ` (${r.email_error})` : ""}` : ""}</p>
                      <p className="mt-1 whitespace-pre-wrap">{r.body}</p>
                    </div>
                  ))}
                  {m.handled && <p className="mt-2 text-xs text-ok">{incidentStatus(m.status) === "answered" ? "Respondido" : "Cerrado"}{m.handled_by ? ` por ${names.get(m.handled_by) ?? "admin"}` : ""}{m.handled_at ? ` el ${formatDateTimeEs(m.handled_at)}` : ""}.</p>}
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    {team && !m.handled && hasPermission(s.profile, "org.delete") && <InviteFromMessage id={m.id} who={team} />}
                    {canManage && <ReplyForm id={m.id} name={m.name} />}
                    <a className="btn-ghost text-xs" href={`mailto:${encodeURIComponent(m.email)}?subject=${encodeURIComponent("Re: tu mensaje a Ritmya")}`}>Abrir en mi correo</a>
                    {canManage && <HandledButton id={m.id} handled={m.handled} />}
                  </div>
                </Card>
              </li>
            );
          })}
        </ul>
      )}
      <Pagination base="/app/admin/mensajes" params={params} page={page} size={size} total={count} shown={msgs.length} label="mensajes" />
    </>
  );
}
