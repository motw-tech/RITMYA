import Link from "next/link";
import { notFound } from "next/navigation";
import { Notice, Panel, SectionTitle, Tile } from "@/components/app/creator/ui";
import { CampaignCover } from "@/components/app/creator/CampaignCover";
import { Icon } from "@/components/app/icons";
import { requireRole } from "@/lib/auth";
import { requireEventsEnabled } from "@/lib/event-flow";
import { getMyOrg } from "@/lib/orgs";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { fetchAll, inChunks } from "@/lib/paginate";
import { primaryAccount } from "@/lib/creators";
import { platformLabel } from "@/lib/platforms";
import { formatMoney, formatNumber } from "@/lib/pricing";
import { eventOrgMessages } from "@/lib/event-flow";
import { formatDateTimeEs } from "@/lib/dates";
import { canCancelEvent, canCloseEvent, canDecideEventApplication, canMessageEventAccepted, canRemoveAcceptedFromEvent, canEditEvent, EVENT_APPLICATION_STATUS, EVENT_STATUS, eventContentText, eventKindLabel, eventPhase, formatEventDate, spotsLeft } from "@/lib/events";
import type { CreatorAccount } from "@/lib/database.types";
import { ApplicationDecision, EventActions, MessageAccepted, RemoveAccepted } from "./EventControls";

export const metadata = { title: "Evento" };

export default async function OrgEventDetail({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ creado?: string }> }) {
  requireEventsEnabled();
  const s = await requireRole("artist");
  const { id } = await params;
  const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const supabase = await createClient();
  const [{ data: event }, apps] = await Promise.all([
    // Clave de servicio por la dirección (#429); la organización se comprueba justo después (notFound si no es suya).
    createAdminClient().from("events").select("*").eq("id", id).maybeSingle(),
    fetchAll((from, to) => supabase.from("event_applications").select("*").eq("event_id", id).order("created_at").order("id").range(from, to)),
  ]);
  if (!event) notFound();
  // La organización sale del evento (los enlaces de los avisos abren aunque no sea la activa).
  const bundle = await getMyOrg(s, { orgId: event.org_id });
  if (!bundle || bundle.org.id !== event.org_id) notFound();
  const e = event;
  const now = new Date();

  // Nombres y cuenta principal de los creadores (con la clave de servicio, ya comprobado que el evento es de la organización).
  const admin = createAdminClient();
  const ids = apps.map((a) => a.creator_id);
  const [creators, accounts, messages] = await Promise.all([
    inChunks(ids, (x) => admin.from("creators").select("user_id, display_name, avatar_url").in("user_id", x)),
    inChunks(ids, (x) => admin.from("creator_accounts").select("*").in("creator_id", x)),
    eventOrgMessages(id),
  ]);
  const cr = (uid: string) => creators.find((c) => c.user_id === uid);
  const accountOf = (uid: string) => primaryAccount((accounts as CreatorAccount[]).filter((a) => a.creator_id === uid));
  const name = (uid: string) => cr(uid)?.display_name ?? "Creador";

  const pending = apps.filter((a) => a.status === "pending");
  const accepted = apps.filter((a) => a.status === "accepted");
  const others = apps.filter((a) => a.status === "rejected" || a.status === "withdrawn");
  const left = spotsLeft(e.spots, accepted.length);
  const phase = eventPhase(e, now);
  const editNo = canEditEvent(e.status);
  const decideBlocked = e.status !== "published" ? "El evento no está publicado: no se pueden responder solicitudes." : new Date(e.starts_at) <= now ? "El evento ya ha empezado." : null;

  const person = (uid: string, message: string | null, when: string) => {
    const acc = accountOf(uid);
    return (
      // Ancho mínimo: si no cabe junto a Aceptar/Rechazar, los botones bajan de línea y el nombre no se parte (#427).
      <div className="min-w-[14rem] flex-1">
        <p className="font-semibold">{name(uid)}</p>
        <p className="text-xs text-muted">
          {acc ? `${platformLabel(acc.platform)} @${acc.handle}${acc.followers ? ` · ${formatNumber(acc.followers)} seguidores` : ""}` : "Sin cuenta vinculada"} · {formatDateTimeEs(when)}
        </p>
        {message && <p className="mt-1 whitespace-pre-wrap text-sm text-foreground/80">«{message}»</p>}
      </div>
    );
  };

  return (
    <>
      <Link href="/app/artista/eventos" className="mb-4 inline-flex min-h-11 items-center gap-1 text-xs text-muted hover:text-foreground"><Icon name="arrow" size={14} className="rotate-180" /> Todos los eventos</Link>

      {sp.creado === "revision" && <div className="mb-4"><Notice tone="ok" title="Evento enviado a Ritmya">Lo revisamos antes de publicarlo. Te avisamos en el panel y por email.</Notice></div>}
      {sp.creado === "borrador" && <div className="mb-4"><Notice tone="ok" title="Borrador guardado">Solo lo ve tu equipo. Envíalo a revisión cuando esté listo.</Notice></div>}
      {e.status === "draft" && e.review_note && <div className="mb-4"><Notice tone="warn" title="Ritmya te pide cambios" action={<Link href={`/app/artista/eventos/${e.id}/editar`} className="btn-primary min-h-11 text-xs">Editar y reenviar</Link>}>{e.review_note}</Notice></div>}
      {e.status === "cancelled" && <div className="mb-4"><Notice tone="danger" title="Evento cancelado">{e.cancel_reason ?? "Sin motivo."}</Notice></div>}

      <Panel className="mb-6">
        <div className="grid grid-cols-1 gap-5 md:grid-cols-[280px_minmax(0,1fr)]">
          <CampaignCover image={e.image_url} video={null} className="aspect-[16/10]" sizes="(min-width: 768px) 280px, 100vw" />
          <div className="min-w-0 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${phase.tone}`}>{phase.label}</span>
              <span className="text-xs text-muted">{eventKindLabel(e.kind)}</span>
            </div>
            <h1 className=" text-2xl font-semibold">{e.title}</h1>
            <p className="text-sm text-foreground/80"><Icon name="clock" size={14} className="inline" /> {formatEventDate(e.starts_at)} · {e.venue} ({e.city})</p>
            {(e.content_types?.length > 0 || e.budget_cents != null) && <p className="text-sm text-foreground/80">{e.content_types?.length ? `Buscas ${eventContentText(e.content_types)}` : "Sin contenido indicado"}{e.budget_cents != null ? ` · presupuesto ${formatMoney(e.budget_cents)}` : ""}</p>}
            <p className="text-xs text-muted">Apuntarse hasta el {formatEventDate(e.apply_by)} · {EVENT_STATUS[e.status].hint}</p>
            <div className="flex flex-wrap gap-2 pt-1">
              {!editNo && <Link href={`/app/artista/eventos/${e.id}/editar`} className="btn-secondary min-h-11 text-xs">{e.status === "draft" ? "Editar y enviar a revisión" : "Editar"}</Link>}
            </div>
          </div>
        </div>
      </Panel>

      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        <Tile label="Plazas" value={e.spots} icon="ticket" />
        <Tile label="Aceptados" value={accepted.length} icon="check" tone="ok" hint={`${left} libre${left === 1 ? "" : "s"}`} />
        <Tile label="Por responder" value={pending.length} icon="bell" tone={pending.length ? "warn" : undefined} />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-6">
          <Panel>
            <SectionTitle icon="bell" aside={pending.length ? `${pending.length} pendiente${pending.length > 1 ? "s" : ""}` : undefined}>Solicitudes por responder</SectionTitle>
            {pending.length ? (
              <ul className="divide-y divide-border">
                {pending.map((a) => {
                  const acceptNo = canDecideEventApplication(a.status, e, accepted.length, true, now);
                  return (
                    <li key={a.id} className="flex flex-wrap items-start gap-3 py-3">
                      {person(a.creator_id, a.message, a.created_at)}
                      <ApplicationDecision applicationId={a.id} name={name(a.creator_id)} blocked={decideBlocked} acceptBlocked={acceptNo} />
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="text-sm text-muted">{e.status === "published" ? "No hay solicitudes pendientes." : e.status === "draft" || e.status === "pending_review" ? "Cuando Ritmya lo publique, aquí verás a los creadores que se apuntan." : "No hay solicitudes pendientes."}</p>
            )}
          </Panel>

          <Panel>
            <SectionTitle icon="check" aside={`${accepted.length} de ${e.spots}`}>Aceptados</SectionTitle>
            {accepted.length ? (
              <ul className="divide-y divide-border">
                {accepted.map((a) => (
                  <li key={a.id} className="flex flex-wrap items-start gap-3 py-3">
                    {person(a.creator_id, a.message, a.decided_at ?? a.created_at)}
                    <RemoveAccepted applicationId={a.id} name={name(a.creator_id)} blocked={canRemoveAcceptedFromEvent(a.status, e, now)} />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted">Todavía no has aceptado a nadie.</p>
            )}
            {/* Canal con los aceptados sin compartir datos de contacto (#428). */}
            {accepted.length > 0 && (
              <div className="mt-4 border-t border-border pt-4">
                <MessageAccepted eventId={e.id} accepted={accepted.length} blocked={canMessageEventAccepted(e, accepted.length, now)} />
                {messages.length > 0 && (
                  <details className="mt-3 text-xs">
                    <summary className="cursor-pointer text-foreground/80">Mensajes enviados ({messages.length})</summary>
                    <ul className="mt-2 space-y-2">
                      {messages.map((m, i) => <li key={i} className="rounded-lg bg-foreground/[0.03] p-2"><span className="text-muted">{formatDateTimeEs(m.at)}</span><p className="mt-0.5 whitespace-pre-wrap text-foreground/80">{m.text}</p></li>)}
                    </ul>
                  </details>
                )}
              </div>
            )}
          </Panel>

          {others.length > 0 && (
            <Panel>
              <SectionTitle icon="user">Rechazadas o canceladas</SectionTitle>
              <ul className="divide-y divide-border text-sm">
                {others.map((a) => (
                  <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span>{name(a.creator_id)}</span>
                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${EVENT_APPLICATION_STATUS[a.status].tone}`}>{EVENT_APPLICATION_STATUS[a.status].label}</span>
                  </li>
                ))}
              </ul>
            </Panel>
          )}
        </div>

        <div className="space-y-6">
          <Panel>
            <SectionTitle icon="help">Detalles</SectionTitle>
            <p className="whitespace-pre-wrap text-sm text-foreground/80">{e.description || "Sin descripción."}</p>
            {e.requirements && (
              <>
                <p className="mt-4 text-xs font-semibold text-muted">Requisitos</p>
                <p className="mt-1 whitespace-pre-wrap text-sm text-foreground/80">{e.requirements}</p>
              </>
            )}
          </Panel>
          <Panel>
            <SectionTitle icon="alert">Gestionar el evento</SectionTitle>
            <EventActions eventId={e.id} cancelNo={canCancelEvent(e, now)} closeNo={canCloseEvent(e.status)} accepted={accepted.length} pending={pending.length} />
          </Panel>
        </div>
      </div>
    </>
  );
}
