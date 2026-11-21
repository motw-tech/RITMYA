import "server-only";
import { after } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendEmail, simpleMail } from "@/lib/email";
import { siteUrl } from "@/lib/env";
import { dbErrorMessage, logActivity, reportError } from "@/lib/db";
import { notifyOrg, userContact } from "@/lib/notify";
import { addCreatorNotice, pushCreatorNotice } from "@/lib/creator-notices";
import { EVENTS_ENABLED, formatEventDate, MAX_EVENT_MESSAGES_PER_DAY } from "@/lib/events";
import { notFound } from "next/navigation";
import { fetchAll, inChunks } from "@/lib/paginate";

/**
 * Lógica compartida de eventos (la usan la organización y el admin): responder solicitudes, cancelar y cerrar, con
 * los avisos. Lo que tiene carreras posibles (plazas, estados) va por las RPC event_* con el evento bloqueado; aquí
 * quedan los avisos, que salen después de responder (after) y con los fallos registrados.
 */

type Res = { ok: boolean; error?: string; info?: string };

/**
 * Páginas de eventos con EVENTS_ENABLED apagado: 404 desde la propia página (no solo desde el layout, que se pinta en
 * paralelo y dejaba el contenido de la página dentro del HTML).
 */
export function requireEventsEnabled() {
  if (!EVENTS_ENABLED) notFound();
}

export const creatorEventHref = (id: string) => `${siteUrl()}/app/creador/eventos/${id}`;
export const orgEventHref = (id: string) => `/app/artista/eventos/${id}`;

/** Mensaje de un error de las RPC de eventos (las nuestras ya vienen en español con P0001). */
export function eventError(error: { code?: string; message: string } | null, context: string): string {
  if (error?.code === "P0001") return error.message;
  if (error) reportError(context, error);
  return dbErrorMessage(error, "No se ha podido completar. Inténtalo de nuevo.");
}

/** Correo a uno o varios creadores, tras responder; los fallos quedan en activity_log (email.failed). */
export function mailCreators(ids: string[], build: () => { subject: string; text: string; cta: { label: string; href: string } }, context: string) {
  if (!ids.length) return;
  after(async () => {
    const m = build();
    const failed: { to: string; subject: string; error?: string }[] = [];
    for (const id of [...new Set(ids)]) {
      try {
        // También en su panel (Avisos, 19/11/2026).
        await addCreatorNotice(id, { title: m.subject, body: m.text, href: m.cta.href, kind: "event" });
        const { email } = await userContact(id);
        if (!email) {
          await pushCreatorNotice(id, { title: m.subject, body: m.text, href: m.cta.href });
          continue;
        }
        const r = await sendEmail(simpleMail(email, m.subject, m.text, m.cta, "event.notice"));
        if (!r.ok && !r.skipped) failed.push({ to: email, subject: m.subject, error: r.error });
      } catch (e) {
        reportError(`aviso de evento no enviado: ${context}`, e, { creator: id });
      }
    }
    if (failed.length) await logActivity(null, "email.failed", "email", context, { failed });
  });
}

/** Acepta o rechaza una solicitud (organización). Aviso al creador por email; la plaza la controla event_decide. */
export async function decideEventApplication(actorId: string, appId: string, accept: boolean): Promise<Res> {
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("event_decide", { p_app: appId, p_actor: actorId, p_accept: accept });
  if (error) return { ok: false, error: eventError(error, "event_decide") };
  const r = data as { creator_id: string; event_id: string; title: string; starts_at: string; city: string; venue: string; spots_left: number };
  mailCreators(
    [r.creator_id],
    () =>
      accept
        ? { subject: `¡Vas a ${r.title}!`, text: `Te han aceptado en «${r.title}»: ${formatEventDate(r.starts_at)} en ${r.venue} (${r.city}). Si al final no puedes ir, cancela tu solicitud desde tu panel para dejar la plaza a otro creador.`, cta: { label: "Ver el evento", href: creatorEventHref(r.event_id) } }
        : { subject: `${r.title}: esta vez no`, text: `Gracias por apuntarte a «${r.title}». Esta vez no ha salido: han elegido otros perfiles. Sigue atento, hay eventos nuevos a menudo.`, cta: { label: "Ver eventos", href: `${siteUrl()}/app/creador/eventos` } },
    `event_application:${appId}`,
  );
  return { ok: true, info: accept ? `Aceptado. Le avisamos por email.${r.spots_left === 0 ? " Ya no quedan plazas libres." : ` Quedan ${r.spots_left} plaza${r.spots_left === 1 ? "" : "s"}.`}` : "Rechazada. Le avisamos por email." };
}

/**
 * Quita a un creador aceptado (#428): la solicitud pasa a rechazada (libera la plaza) con el motivo, que le llega por
 * email y queda en Actividad. Actualización condicionada a que siga aceptada: dos clics a la vez no la tocan dos veces.
 */
export async function removeAcceptedFromEvent(actorId: string, appId: string, reason: string): Promise<Res> {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("event_applications")
    .update({ status: "rejected", decided_by: actorId, decided_at: new Date().toISOString() })
    .eq("id", appId)
    .eq("status", "accepted")
    .select("creator_id, event_id")
    .maybeSingle();
  if (error) return { ok: false, error: eventError(error, "event_remove_accepted") };
  if (!data) return { ok: false, error: "Esta persona ya no estaba aceptada." };
  const { data: ev } = await admin.from("events").select("title").eq("id", data.event_id).maybeSingle();
  const title = ev?.title ?? "el evento";
  await logActivity(actorId, "event.accepted_removed", "event", data.event_id, { application_id: appId, creator_id: data.creator_id, reason });
  mailCreators(
    [data.creator_id],
    () => ({ subject: `${title}: ya no tienes plaza`, text: `La organización te ha quitado de «${title}». Motivo: ${reason}`, cta: { label: "Ver el evento", href: creatorEventHref(data.event_id) } }),
    `event_application:${appId}`,
  );
  return { ok: true, info: "Le hemos quitado del evento y le avisamos por email. La plaza vuelve a estar libre." };
}

/**
 * Mensaje de la organización a todos sus creadores aceptados (#428): les llega por email y lo ven en la ficha del
 * evento (se lee de Actividad, event.org_message). Sin compartir emails ni teléfonos entre las dos partes.
 */
export async function messageEventAccepted(actorId: string, eventId: string, title: string, orgName: string, message: string): Promise<Res> {
  const admin = createAdminClient();
  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const { count, error: countError } = await admin.from("activity_log").select("id", { count: "exact", head: true }).eq("action", "event.org_message").eq("object_id", eventId).gte("created_at", since);
  if (countError) return { ok: false, error: eventError(countError, "event_message_count") };
  if ((count ?? 0) >= MAX_EVENT_MESSAGES_PER_DAY) return { ok: false, error: `Como mucho ${MAX_EVENT_MESSAGES_PER_DAY} mensajes al día por evento. Junta los avisos en uno.` };
  const { data: apps, error } = await admin.from("event_applications").select("creator_id").eq("event_id", eventId).eq("status", "accepted");
  if (error) return { ok: false, error: eventError(error, "event_message_recipients") };
  const ids = (apps ?? []).map((a) => a.creator_id);
  if (!ids.length) return { ok: false, error: "Todavía no has aceptado a nadie." };
  await logActivity(actorId, "event.org_message", "event", eventId, { message, recipients: ids.length });
  mailCreators(ids, () => ({ subject: `${orgName} sobre ${title}`, text: message, cta: { label: "Ver el evento", href: creatorEventHref(eventId) } }), `event_message:${eventId}`);
  return { ok: true, info: `Mensaje enviado a ${ids.length} creador${ids.length === 1 ? "" : "es"}. Les llega por email y lo ven en la ficha del evento.` };
}

/** Mensajes de la organización a los aceptados de un evento, del más reciente al más antiguo (#428). */
export async function eventOrgMessages(eventId: string): Promise<{ at: string; text: string }[]> {
  const { data, error } = await createAdminClient().from("activity_log").select("created_at, details").eq("action", "event.org_message").eq("object_id", eventId).order("created_at", { ascending: false }).limit(20);
  if (error) {
    reportError("eventOrgMessages", error);
    return [];
  }
  return (data ?? []).map((r) => ({ at: r.created_at, text: String((r.details as { message?: string } | null)?.message ?? "") })).filter((m) => m.text);
}

/** Cancela el evento con motivo: avisa a los aceptados (y a los que esperaban respuesta) y, si lo cancela Ritmya, a la organización. */
export async function cancelEvent(actorId: string, by: "org" | "admin", eventId: string, reason: string): Promise<Res> {
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("event_cancel", { p_event: eventId, p_actor: actorId, p_reason: reason });
  if (error) return { ok: false, error: eventError(error, "event_cancel") };
  const r = data as { org_id: string; title: string; starts_at: string; from: string; accepted: string[]; pending: string[] };
  const motive = reason.trim();
  mailCreators(r.accepted ?? [], () => ({ subject: `Evento cancelado: ${r.title}`, text: `Lo sentimos: «${r.title}» (${formatEventDate(r.starts_at)}) se ha cancelado. Motivo: ${motive}`, cta: { label: "Ver eventos", href: `${siteUrl()}/app/creador/eventos` } }), `event:${eventId}:cancel`);
  mailCreators(r.pending ?? [], () => ({ subject: `Evento cancelado: ${r.title}`, text: `«${r.title}», al que te habías apuntado, se ha cancelado y tu solicitud queda cerrada. Motivo: ${motive}`, cta: { label: "Ver eventos", href: `${siteUrl()}/app/creador/eventos` } }), `event:${eventId}:cancel`);
  if (by === "admin") await notifyOrg(r.org_id, `Ritmya ha cancelado ${r.title}`, `Ritmya ha cancelado el evento «${r.title}». Motivo: ${motive}`, orgEventHref(eventId), { kind: "event" });
  const n = r.accepted?.length ?? 0;
  return { ok: true, info: n ? `Evento cancelado. Avisamos por email a ${n} creador${n === 1 ? "" : "es"} aceptado${n === 1 ? "" : "s"}.` : "Evento cancelado." };
}

/**
 * Cierra un evento publicado: las solicitudes pendientes se cierran y se avisa a esos creadores.
 * `actorId` null = el sistema (cron diario, cuando el evento ya se ha celebrado).
 */
export async function closeEvent(actorId: string | null, eventId: string): Promise<Res> {
  const admin = createAdminClient();
  // p_actor admite null en SQL (closed_by/decided_by quedan vacíos); el tipo generado no lo refleja.
  const { data, error } = await admin.rpc("event_close", { p_event: eventId, p_actor: actorId as string });
  if (error) return { ok: false, error: eventError(error, "event_close") };
  const r = data as { title: string; pending: string[] };
  mailCreators(r.pending ?? [], () => ({ subject: `${r.title}: solicitudes cerradas`, text: `«${r.title}» ya no admite más creadores y tu solicitud queda cerrada. Gracias por apuntarte: sigue atento, hay eventos nuevos a menudo.`, cta: { label: "Ver eventos", href: `${siteUrl()}/app/creador/eventos` } }), `event:${eventId}:close`);
  return { ok: true, info: "Evento cerrado." };
}

/** Cierra los eventos publicados que ya se han celebrado (cron diario de limpieza). */
export async function closePastEvents(): Promise<{ closed: number; errors: number }> {
  const { data, error } = await createAdminClient().from("events").select("id").eq("status", "published").lt("starts_at", new Date().toISOString()).limit(200);
  if (error) throw new Error(error.message);
  let closed = 0;
  let errors = 0;
  for (const e of data ?? []) {
    const r = await closeEvent(null, e.id);
    if (r.ok) closed++;
    else {
      errors++;
      reportError("closePastEvents", new Error(r.error ?? "event_close"), { eventId: e.id });
    }
  }
  return { closed, errors };
}

/**
 * Plazas ocupadas (aceptados) por evento. Con la clave de servicio: el creador no lee las solicitudes de otros, pero
 * sí necesita saber cuántas plazas quedan. Solo cuenta; no expone quién va.
 */
export async function acceptedByEvent(eventIds: string[]): Promise<Map<string, number>> {
  const admin = createAdminClient();
  const rows = await inChunks<{ event_id: string }>(eventIds, (ids) =>
    fetchAll<{ event_id: string }>((from, to) => admin.from("event_applications").select("event_id").in("event_id", ids).eq("status", "accepted").order("id").range(from, to)).then((data) => ({ data, error: null })),
  );
  const m = new Map<string, number>();
  for (const r of rows) m.set(r.event_id, (m.get(r.event_id) ?? 0) + 1);
  return m;
}

/** Solicitudes de eventos por responder de una organización (contador del menú). 0 si no se puede leer. */
export async function orgEventPendingCount(orgId: string): Promise<number> {
  const { count, error } = await createAdminClient().from("event_applications").select("id, events!inner(org_id)", { count: "exact", head: true }).eq("events.org_id", orgId).eq("status", "pending");
  if (error) reportError("orgEventPendingCount", error, { orgId });
  return count ?? 0;
}

/** Eventos esperando la revisión de Ritmya (contador del menú del admin). 0 si no se puede leer. */
export async function eventsInReviewCount(): Promise<number> {
  const { count, error } = await createAdminClient().from("events").select("id", { count: "exact", head: true }).eq("status", "pending_review").is("review_note", null);
  if (error) reportError("eventsInReviewCount", error);
  return count ?? 0;
}
