import Link from "next/link";
import { notFound } from "next/navigation";
import { Card, PageTitle } from "@/components/app/ui";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { hasPermission } from "@/lib/admin-permissions";
import { must } from "@/lib/must";
import { fetchAll, inChunks } from "@/lib/paginate";
import { formatDateTimeEs } from "@/lib/dates";
import { canCancelEvent, EVENT_APPLICATION_STATUS, EVENT_STATUS, eventContentText, eventKindLabel, formatEventDate, spotsLeft } from "@/lib/events";
import { formatMoney } from "@/lib/pricing";
import { EventCancelButton, EventReviewButtons } from "../EventAdminButtons";

/** Ficha de un evento para el admin: datos, revisión, solicitudes y cancelar. */
export default async function AdminEventDetail({ params }: { params: Promise<{ id: string }> }) {
  const s = await requireRole("admin");
  const canManage = hasPermission(s.profile, "platform.manage");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const admin = createAdminClient();
  const res = await admin.from("events").select("*").eq("id", id).maybeSingle();
  const e = must(res, "evento");
  if (!e) notFound();
  const [orgRes, apps] = await Promise.all([
    admin.from("organizations").select("id, name").eq("id", e.org_id).maybeSingle(),
    fetchAll((from, to) => admin.from("event_applications").select("*").eq("event_id", id).order("created_at").order("id").range(from, to)),
  ]);
  const org = must(orgRes, "organización");
  const creators = await inChunks(apps.map((a) => a.creator_id), (x) => admin.from("creators").select("user_id, display_name").in("user_id", x));
  const name = (uid: string) => creators.find((c) => c.user_id === uid)?.display_name ?? "Creador";
  const accepted = apps.filter((a) => a.status === "accepted").length;
  const cancelNo = canCancelEvent(e);
  const st = EVENT_STATUS[e.status];

  return (
    <>
      <Link href="/app/admin/eventos" className="mb-3 inline-block text-xs text-muted hover:underline">← Eventos</Link>
      <PageTitle title={e.title} intro={`${eventKindLabel(e.kind)} · ${org?.name ?? "Organización"} · ${e.city}`} actions={<span className={`badge ${st.light}`}>{st.label}</span>} />
      {e.status === "pending_review" && canManage && (
        <Card title="Revisión" className="mb-6">
          <p className="mb-3 text-sm text-muted">El artista nos pide activar este evento: mira el tipo, el contenido que busca, su presupuesto y la ciudad, y decide cómo activarlo (influencers, TikTok o con el artista). Al publicarlo, los creadores aprobados lo ven y pueden apuntarse.</p>
          <EventReviewButtons id={e.id} version={e.updated_at} />
        </Card>
      )}
      {e.status === "draft" && e.review_note && <Card className="mb-6" title="Devuelto a la organización"><p className="text-sm">{e.review_note}</p></Card>}
      {e.status === "cancelled" && <Card className="mb-6" title="Cancelado"><p className="text-sm">{e.cancel_reason ?? "Sin motivo."} · {formatDateTimeEs(e.closed_at)}</p></Card>}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Datos">
          <dl className="grid grid-cols-1 gap-x-3 gap-y-1 text-sm sm:grid-cols-[140px_minmax(0,1fr)] sm:gap-y-2 [&_dd]:min-w-0 [&_dd]:[overflow-wrap:anywhere] [&_dd]:mb-1 sm:[&_dd]:mb-0">
            <dt className="text-muted">Organización</dt><dd><Link href={`/app/admin/artistas/${e.org_id}`} className="text-brand hover:underline">{org?.name ?? "—"}</Link></dd>
            <dt className="text-muted">Fecha</dt><dd>{formatEventDate(e.starts_at)}</dd>
            <dt className="text-muted">Apuntarse hasta</dt><dd>{formatEventDate(e.apply_by)}</dd>
            <dt className="text-muted">Lugar</dt><dd>{e.venue} ({e.city})</dd>
            <dt className="text-muted">Contenido</dt><dd>{eventContentText(e.content_types) || "—"}</dd>
            <dt className="text-muted">Presupuesto</dt><dd>{e.budget_cents != null ? formatMoney(e.budget_cents) : "—"}</dd>
            <dt className="text-muted">Plazas</dt><dd>{accepted} aceptados de {e.spots} · {spotsLeft(e.spots, accepted)} libres</dd>
            <dt className="text-muted">Imagen</dt><dd className="break-all">{e.image_url ? <a href={e.image_url} target="_blank" rel="noopener noreferrer" className="text-brand hover:underline">{e.image_url}</a> : "—"}</dd>
            <dt className="text-muted">Enviado</dt><dd>{formatDateTimeEs(e.submitted_at)}</dd>
            <dt className="text-muted">Publicado</dt><dd>{formatDateTimeEs(e.published_at)}</dd>
          </dl>
          <p className="mt-4 text-xs font-semibold uppercase tracking-wide text-muted">Descripción</p>
          <p className="mt-1 whitespace-pre-wrap text-sm">{e.description || "—"}</p>
          {e.requirements && (
            <>
              <p className="mt-4 text-xs font-semibold uppercase tracking-wide text-muted">Requisitos</p>
              <p className="mt-1 whitespace-pre-wrap text-sm">{e.requirements}</p>
            </>
          )}
          {canManage && !cancelNo && <div className="mt-4"><EventCancelButton id={e.id} /></div>}
        </Card>
        <Card title={`Solicitudes (${apps.length})`}>
          {apps.length ? (
            <ul className="divide-y divide-border text-sm">
              {apps.map((a) => (
                <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <div className="min-w-0">
                    <Link href={`/app/admin/creadores/${a.creator_id}`} className="font-medium hover:underline">{name(a.creator_id)}</Link>
                    <p className="text-xs text-muted">{formatDateTimeEs(a.created_at)}{a.message ? ` · «${a.message}»` : ""}</p>
                  </div>
                  <span className="badge bg-border text-muted">{EVENT_APPLICATION_STATUS[a.status].label}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted">Nadie se ha apuntado todavía.</p>
          )}
        </Card>
      </div>
    </>
  );
}
