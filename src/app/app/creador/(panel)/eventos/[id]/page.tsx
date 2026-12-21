import Link from "next/link";
import { notFound } from "next/navigation";
import { Notice, Panel, SectionTitle } from "@/components/app/creator/ui";
import { CampaignCover } from "@/components/app/creator/CampaignCover";
import { Icon } from "@/components/app/icons";
import { requireRole } from "@/lib/auth";
import { requireEventsEnabled } from "@/lib/event-flow";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { acceptedByEvent, eventOrgMessages } from "@/lib/event-flow";
import { formatDateTimeEs } from "@/lib/dates";
import { canApplyToEvent, canWithdrawFromEvent, EVENT_APPLICATION_STATUS, eventContentText, eventKindLabel, creatorEventPhase, formatEventDate, spotsLeft } from "@/lib/events";
import { JoinEvent, LeaveEvent } from "../EventJoin";

export const metadata = { title: "Evento" };

/** Ficha de un evento para el creador: qué es, cuándo y dónde, plazas libres, «Me apunto» y el estado de su solicitud. */
export default async function CreatorEvent({ params }: { params: Promise<{ id: string }> }) {
  requireEventsEnabled();
  const s = await requireRole("creator");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const supabase = await createClient();
  // La RLS solo deja ver eventos publicados (o cerrados/cancelados en los que se apuntó) a creadores aprobados y activos.
  const [{ data: e }, { data: app }] = await Promise.all([
    supabase.from("events").select("id, org_id, title, description, kind, content_types, city, starts_at, apply_by, spots, requirements, image_url, status, cancel_reason").eq("id", id).maybeSingle(),
    supabase.from("event_applications").select("*").eq("event_id", id).eq("creator_id", s.userId).maybeSingle(),
  ]);
  if (!e) notFound();
  const [taken, { data: org }] = await Promise.all([acceptedByEvent([e.id]), createAdminClient().from("organizations").select("name").eq("id", e.org_id).maybeSingle()]);
  const accepted = taken.get(e.id) ?? 0;
  const now = new Date();
  const mine = app?.status ?? null;
  // La dirección exacta solo para los aceptados (#429): con su sesión no se puede leer, se pide con la clave de servicio.
  const venue = mine === "accepted" ? (await createAdminClient().from("events").select("venue").eq("id", e.id).maybeSingle()).data?.venue ?? null : null;
  // Mensajes de la organización a sus aceptados (#428): solo los ve quien está aceptado.
  const messages = mine === "accepted" ? await eventOrgMessages(e.id) : [];
  const phase = creatorEventPhase(e, now);
  const left = spotsLeft(e.spots, accepted);
  const applyNo = canApplyToEvent(e, accepted, mine, now);
  const leaveNo = canWithdrawFromEvent(mine, e.starts_at, now, e.status);

  return (
    <>
      <Link href="/app/creador/eventos" className="mb-4 inline-flex min-h-11 items-center gap-1 text-xs text-subtle hover:text-foreground"><Icon name="arrow" size={14} className="rotate-180" /> Todos los eventos</Link>
      {e.status === "cancelled" && <div className="mb-4"><Notice tone="danger" title="Evento cancelado">{e.cancel_reason ?? "La organización ha cancelado el evento."}</Notice></div>}
      <Panel className="mb-6">
        <div className="grid grid-cols-1 gap-5 md:grid-cols-[320px_minmax(0,1fr)]">
          <CampaignCover image={e.image_url} video={null} className="aspect-[16/10]" sizes="(min-width: 768px) 320px, 100vw" />
          <div className="min-w-0 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${phase.tone}`}>{phase.label}</span>
              <span className="text-xs text-subtle">{eventKindLabel(e.kind)}{org?.name ? ` · ${org.name}` : ""}</span>
            </div>
            <h1 className=" text-2xl font-semibold">{e.title}</h1>
            <p className="text-sm"><Icon name="clock" size={14} className="inline" /> {formatEventDate(e.starts_at)}</p>
            <p className="text-sm text-subtle">{venue ? `${venue} · ${e.city}` : `${e.city} · la dirección exacta te la damos si te aceptan`}</p>
            {e.content_types?.length > 0 && <p className="text-sm">Contenido que se busca: {eventContentText(e.content_types)}</p>}
            <p className="text-xs text-subtle">Apuntarse hasta el {formatEventDate(e.apply_by)} · {e.status === "published" ? `${left} de ${e.spots} plazas libres` : `${e.spots} plazas`}</p>
          </div>
        </div>
      </Panel>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <Panel>
          <SectionTitle icon="help">Qué es</SectionTitle>
          <p className="whitespace-pre-wrap text-sm">{e.description || "Sin descripción."}</p>
          {e.requirements && (
            <>
              <p className="mt-4 text-xs font-semibold text-subtle">Requisitos</p>
              <p className="mt-1 whitespace-pre-wrap text-sm">{e.requirements}</p>
            </>
          )}
        </Panel>
        <Panel>
          <SectionTitle icon="ticket">Tu solicitud</SectionTitle>
          {mine && mine !== "withdrawn" ? (
            <div className="space-y-3">
              <span className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold ${EVENT_APPLICATION_STATUS[mine].tone}`}>{EVENT_APPLICATION_STATUS[mine].label}</span>
              <p className="text-sm text-subtle">
                {mine === "pending" && "La organización todavía no ha respondido. Te avisamos por email."}
                {mine === "accepted" && (e.status === "cancelled" ? "El evento se ha cancelado." : `¡Vas! ${formatEventDate(e.starts_at)} en ${venue ?? e.city}${venue ? ` (${e.city})` : ""}. Si al final no puedes ir, cancela tu plaza para que la aproveche otro creador.`)}
                {mine === "rejected" && "Esta vez no ha salido. Sigue atento: hay eventos nuevos a menudo."}
              </p>
              {app?.message && <p className="text-xs text-subtle">Tu mensaje: «{app.message}»</p>}
              {!leaveNo && !s.viewingAs && <LeaveEvent eventId={e.id} accepted={mine === "accepted"} />}
              {messages.length > 0 && (
                <div className="border-t border-border pt-3">
                  <p className="text-xs font-medium text-subtle">Mensajes de {org?.name ?? "la organización"}</p>
                  <ul className="mt-2 space-y-2 text-sm">
                    {messages.map((m, i) => <li key={i} className="rounded-lg bg-foreground/[0.03] p-2.5"><span className="text-xs text-subtle">{formatDateTimeEs(m.at)}</span><p className="mt-0.5 whitespace-pre-wrap">{m.text}</p></li>)}
                  </ul>
                </div>
              )}
            </div>
          ) : s.viewingAs ? (
            <p className="text-sm text-subtle">Solo lectura (modo vista).</p>
          ) : (
            <>
              {mine === "withdrawn" && <p className="mb-3 text-xs text-subtle">Cancelaste tu solicitud. Puedes volver a apuntarte si quedan plazas.</p>}
              <JoinEvent eventId={e.id} blocked={applyNo} />
            </>
          )}
        </Panel>
      </div>
    </>
  );
}
