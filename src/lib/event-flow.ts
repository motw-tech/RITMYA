import "server-only";
import { after } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendEmail, simpleMail } from "@/lib/email";
import { siteUrl } from "@/lib/env";
import { dbErrorMessage, logActivity, reportError } from "@/lib/db";
import { notifyOrg, userContact } from "@/lib/notify";
import { formatEventDate } from "@/lib/events";
import { fetchAll, inChunks } from "@/lib/paginate";

/**
 * Lógica compartida de eventos (la usan la organización y el admin): responder solicitudes, cancelar y cerrar, con
 * los avisos. Lo que tiene carreras posibles (plazas, estados) va por las RPC event_* con el evento bloqueado; aquí
 * quedan los avisos, que salen después de responder (after) y con los fallos registrados.
 */

type Res = { ok: boolean; error?: string; info?: string };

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
        const { email } = await userContact(id);
        if (!email) continue;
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
        ? { subject: `¡Vas a ${r.title}!`, text: `Te han aceptado en «${r.title}»: ${formatEventDate(r.starts_at)} en ${r.venue} (${r.city}). Recuerda que no hay pago: vas por la experiencia. Si al final no puedes ir, cancela tu solicitud desde tu panel para dejar la plaza a otro creador.`, cta: { label: "Ver el evento", href: creatorEventHref(r.event_id) } }
        : { subject: `${r.title}: esta vez no`, text: `Gracias por apuntarte a «${r.title}». Esta vez no ha salido: han elegido otros perfiles. Sigue atento, hay eventos nuevos a menudo.`, cta: { label: "Ver eventos", href: `${siteUrl()}/app/creador/eventos` } },
    `event_application:${appId}`,
  );
  return { ok: true, info: accept ? `Aceptado. Le avisamos por email.${r.spots_left === 0 ? " Ya no quedan plazas libres." : ` Quedan ${r.spots_left} plaza${r.spots_left === 1 ? "" : "s"}.`}` : "Rechazada. Le avisamos por email." };
}

/** Cancela el evento con motivo: avisa a los aceptados (y a los que esperaban respuesta) y, si lo cancela Viralizamos, a la organización. */
export async function cancelEvent(actorId: string, by: "org" | "admin", eventId: string, reason: string): Promise<Res> {
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("event_cancel", { p_event: eventId, p_actor: actorId, p_reason: reason });
  if (error) return { ok: false, error: eventError(error, "event_cancel") };
  const r = data as { org_id: string; title: string; starts_at: string; from: string; accepted: string[]; pending: string[] };
  const motive = reason.trim();
  mailCreators(r.accepted ?? [], () => ({ subject: `Evento cancelado: ${r.title}`, text: `Lo sentimos: «${r.title}» (${formatEventDate(r.starts_at)}) se ha cancelado. Motivo: ${motive}`, cta: { label: "Ver eventos", href: `${siteUrl()}/app/creador/eventos` } }), `event:${eventId}:cancel`);
  mailCreators(r.pending ?? [], () => ({ subject: `Evento cancelado: ${r.title}`, text: `«${r.title}», al que te habías apuntado, se ha cancelado y tu solicitud queda cerrada. Motivo: ${motive}`, cta: { label: "Ver eventos", href: `${siteUrl()}/app/creador/eventos` } }), `event:${eventId}:cancel`);
  if (by === "admin") await notifyOrg(r.org_id, `Viralizamos ha cancelado ${r.title}`, `Viralizamos ha cancelado el evento «${r.title}». Motivo: ${motive}`, orgEventHref(eventId), { kind: "event" });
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

/** Eventos esperando la revisión de Viralizamos (contador del menú del admin). 0 si no se puede leer. */
export async function eventsInReviewCount(): Promise<number> {
  const { count, error } = await createAdminClient().from("events").select("id", { count: "exact", head: true }).eq("status", "pending_review").is("review_note", null);
  if (error) reportError("eventsInReviewCount", error);
  return count ?? 0;
}
