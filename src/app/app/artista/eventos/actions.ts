"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { orgGuard, type OrgGuard } from "@/lib/orgs";
import { adminEmails, contactNotificationMail, sendEmail } from "@/lib/email";
import { siteUrl } from "@/lib/env";
import { dbErrorMessage, logActivity, reportError } from "@/lib/db";
import { firstIssue } from "@/lib/campaign-form";
import { formatMoney } from "@/lib/pricing";
import { eventBriefProblem, eventContentText, eventKindLabel, formatEventDate, canCancelEvent, canCloseEvent, canEditEvent, canMessageEventAccepted, canRemoveAcceptedFromEvent, EVENT_LIMITS, eventReadyProblem, eventRow, eventSchema, MIN_EVENT_REASON } from "@/lib/events";
import { cancelEvent, closeEvent, decideEventApplication, messageEventAccepted, removeAcceptedFromEvent } from "@/lib/event-flow";
import type { EventApplicationStatus, EventStatus } from "@/lib/database.types";

/**
 * Eventos de la organización: crear y editar (borrador o enviar a revisión de Ritmya), responder solicitudes,
 * cancelar y cerrar. Permisos de miembro como las campañas (memberCan "campaigns"), con orgGuard.
 */

export interface Result {
  ok: boolean;
  error?: string;
  info?: string;
}
export type EventFormState = { error?: string; ok?: boolean; info?: string };

const uuid = z.string().uuid("Id no válido");
const fail = (error: string): Result => ({ ok: false, error });

function refresh(eventId?: string) {
  revalidatePath("/app/artista/eventos");
  if (eventId) revalidatePath(`/app/artista/eventos/${eventId}`);
  revalidatePath("/app/admin/eventos");
  revalidatePath("/app/creador/eventos");
  revalidatePath("/app/artista", "layout");
}

/** Evento existente y permiso de la persona en su organización. */
async function eventGuard(eventId: string): Promise<{ g: Extract<OrgGuard, { ok: true }>; e: { id: string; org_id: string; title: string; status: EventStatus; starts_at: string; apply_by: string; spots: number; description: string } } | { error: string }> {
  if (!uuid.safeParse(eventId).success) return { error: "Evento no encontrado." };
  const { data: e } = await createAdminClient().from("events").select("id, org_id, title, status, starts_at, apply_by, spots, description").eq("id", eventId).maybeSingle();
  if (!e) return { error: "Evento no encontrado." };
  const g = await orgGuard({ orgId: e.org_id });
  if (!g.ok) return { error: g.error };
  return { g, e };
}

function mailAdmins(kind: string, from: { name: string; email: string }, message: string) {
  const admins = adminEmails();
  if (admins.length) return sendEmail(contactNotificationMail(admins, { name: from.name, email: from.email, kind, message }));
  return Promise.resolve({ ok: false });
}

/** Crea o edita un evento. `intent`: "draft" (guardar borrador) o "submit" (enviar a revisión de Ritmya). */
export async function saveEventOrg(_prev: EventFormState, formData: FormData): Promise<EventFormState> {
  const raw: Record<string, FormDataEntryValue> = { ...Object.fromEntries(formData), content_types: formData.getAll("content_types").map(String).join(",") };
  const submit = raw.intent === "submit";
  const p = eventSchema.safeParse(raw);
  const editing = typeof raw.id === "string" && raw.id !== "";
  let orgId: string;
  let current: { id: string; status: EventStatus } | null = null;
  let g: Extract<OrgGuard, { ok: true }>;
  if (editing) {
    const r = await eventGuard(String(raw.id));
    if ("error" in r) return { error: r.error };
    const no = canEditEvent(r.e.status);
    if (no) return { error: no };
    g = r.g;
    orgId = r.e.org_id;
    current = r.e;
  } else {
    const o = uuid.safeParse(raw.org_id);
    if (!o.success) return { error: "Organización no válida." };
    const guard = await orgGuard({ orgId: o.data });
    if (!guard.ok) return { error: guard.error };
    g = guard;
    orgId = o.data;
  }
  if (!p.success) return { error: firstIssue(p.error) };
  const row = eventRow(p.data);
  if (submit) {
    const no = eventBriefProblem(row) ?? eventReadyProblem(row);
    if (no) return { error: no };
  }
  const admin = createAdminClient();
  const now = new Date().toISOString();
  const status: EventStatus = submit ? "pending_review" : "draft";
  // Al enviar se borra la nota de Ritmya (ya está atendida); al guardar el borrador se conserva.
  const review = submit ? { submitted_at: now, review_note: null } : {};
  let id: string;
  if (current) {
    const { data: rows, error } = await admin.from("events").update({ ...row, status, ...review }).eq("id", current.id).in("status", ["draft", "pending_review"]).select("id");
    if (error) return { error: dbErrorMessage(error) };
    if (!rows?.length) return { error: "El evento acaba de cambiar de estado. Recarga la página." };
    id = current.id;
  } else {
    // Doble clic o reenvío del formulario (LOG-06 de la auditoría final): el mismo evento creado por la misma persona hace
    // menos de 2 minutos no se crea otra vez; se abre el que ya existe.
    const since = new Date(Date.now() - 2 * 60_000).toISOString();
    const { data: dup } = await admin.from("events").select("id, status").eq("org_id", orgId).eq("created_by", g.s.userId).eq("title", row.title).eq("starts_at", row.starts_at).gte("created_at", since).limit(1).maybeSingle();
    if (dup) redirect(`/app/artista/eventos/${dup.id}?creado=${dup.status === "pending_review" ? "revision" : "borrador"}`);
    const { data, error } = await admin.from("events").insert({ ...row, org_id: orgId, status, created_by: g.s.userId, ...review }).select("id").single();
    if (error || !data) return { error: dbErrorMessage(error, "No se pudo crear el evento.") };
    id = data.id;
  }
  await logActivity(g.s.userId, current ? "event.org_update" : "event.org_create", "event", id, { org_id: orgId, status });
  if (submit) {
    const { data: org } = await admin.from("organizations").select("name").eq("id", orgId).maybeSingle();
    const sent = await mailAdmins("evento propuesto", { name: g.s.profile.full_name ?? g.s.email, email: g.s.email }, `${org?.name ?? "Una organización"} envía el evento «${row.title}»: ${eventKindLabel(row.kind)} en ${row.city}, el ${formatEventDate(row.starts_at)}. Busca ${eventContentText(row.content_types) || "contenido sin indicar"} con un presupuesto de ${row.budget_cents != null ? formatMoney(row.budget_cents) : "sin indicar"}. Revísalo y decide cómo activarlo.\n\n${siteUrl()}/app/admin/eventos/${id}`).catch((e) => ({ ok: false, error: e }));
    // Si el correo no sale, el evento sigue en la bandeja del admin; queda registrado para revisarlo.
    if (!sent.ok) reportError("evento propuesto: aviso al equipo", "error" in sent ? sent.error : new Error("sin destinatarios o envío fallido"), { event: id });
  }
  refresh(id);
  if (!current) redirect(`/app/artista/eventos/${id}?creado=${submit ? "revision" : "borrador"}`);
  return { ok: true, info: submit ? "Enviado a Ritmya. Lo revisamos antes de publicarlo; te avisamos en el panel y por email." : current.status === "pending_review" ? "Guardado como borrador: ya no está en revisión. Envíalo cuando esté listo." : "Borrador guardado." };
}

/** Acepta o rechaza una solicitud. Las plazas las controla event_decide (sin sobreventa con dos aceptaciones a la vez). */
export async function decideEventApplicationOrg(input: { application_id: string; accept: boolean }): Promise<Result> {
  const p = z.object({ application_id: uuid, accept: z.boolean() }).safeParse(input);
  if (!p.success) return fail("Datos no válidos.");
  const { data: a } = await createAdminClient().from("event_applications").select("event_id").eq("id", p.data.application_id).maybeSingle();
  if (!a) return fail("Solicitud no encontrada.");
  const r = await eventGuard(a.event_id);
  if ("error" in r) return fail(r.error);
  const res = await decideEventApplication(r.g.s.userId, p.data.application_id, p.data.accept);
  refresh(a.event_id);
  return res;
}

/** Cancela el evento con motivo (lo leen los creadores aceptados, a los que avisamos). */
export async function cancelEventOrg(input: { event_id: string; reason: string }): Promise<Result> {
  const p = z.object({ event_id: uuid, reason: z.string().trim().min(MIN_EVENT_REASON, `Escribe el motivo (mínimo ${MIN_EVENT_REASON} caracteres): lo verán los creadores.`).max(EVENT_LIMITS.reason, `Motivo: máximo ${EVENT_LIMITS.reason} caracteres`) }).safeParse(input);
  if (!p.success) return fail(firstIssue(p.error));
  const r = await eventGuard(p.data.event_id);
  if ("error" in r) return fail(r.error);
  const no = canCancelEvent(r.e);
  if (no) return fail(no);
  const res = await cancelEvent(r.g.s.userId, "org", r.e.id, p.data.reason);
  if (res.ok) await mailAdmins("evento cancelado", { name: r.g.s.profile.full_name ?? r.g.s.email, email: r.g.s.email }, `La organización ha cancelado «${r.e.title}». Motivo: ${p.data.reason}\n\n${siteUrl()}/app/admin/eventos/${r.e.id}`);
  refresh(r.e.id);
  return res;
}

/** Cierra un evento publicado: no entran más solicitudes y las pendientes se cierran. */
export async function closeEventOrg(input: { event_id: string }): Promise<Result> {
  const p = z.object({ event_id: uuid }).safeParse(input);
  if (!p.success) return fail("Datos no válidos.");
  const r = await eventGuard(p.data.event_id);
  if ("error" in r) return fail(r.error);
  const no = canCloseEvent(r.e.status);
  if (no) return fail(no);
  const res = await closeEvent(r.g.s.userId, r.e.id);
  refresh(r.e.id);
  return res;
}

/** Quita a un creador aceptado con motivo (#428): libera la plaza y le avisamos. */
export async function removeAcceptedOrg(input: { application_id: string; reason: string }): Promise<Result> {
  const p = z.object({ application_id: uuid, reason: z.string().trim().min(MIN_EVENT_REASON, `Escribe el motivo (mínimo ${MIN_EVENT_REASON} caracteres): se lo enviamos al creador.`).max(EVENT_LIMITS.reason, `Motivo: máximo ${EVENT_LIMITS.reason} caracteres`) }).safeParse(input);
  if (!p.success) return fail(firstIssue(p.error));
  const { data: a } = await createAdminClient().from("event_applications").select("event_id, status").eq("id", p.data.application_id).maybeSingle();
  if (!a) return fail("Solicitud no encontrada.");
  const r = await eventGuard(a.event_id);
  if ("error" in r) return fail(r.error);
  const no = canRemoveAcceptedFromEvent(a.status as EventApplicationStatus, r.e);
  if (no) return fail(no);
  const res = await removeAcceptedFromEvent(r.g.s.userId, p.data.application_id, p.data.reason);
  refresh(a.event_id);
  return res;
}

/** Mensaje a todos los creadores aceptados (#428): les llega por email y lo ven en la ficha del evento. */
export async function messageAcceptedOrg(input: { event_id: string; message: string }): Promise<Result> {
  const p = z.object({ event_id: uuid, message: z.string().trim().min(MIN_EVENT_REASON, `Escribe el mensaje (mínimo ${MIN_EVENT_REASON} caracteres).`).max(EVENT_LIMITS.orgMessage, `Mensaje: máximo ${EVENT_LIMITS.orgMessage} caracteres`) }).safeParse(input);
  if (!p.success) return fail(firstIssue(p.error));
  const r = await eventGuard(p.data.event_id);
  if ("error" in r) return fail(r.error);
  const admin = createAdminClient();
  const [{ count }, { data: org }] = await Promise.all([
    admin.from("event_applications").select("id", { count: "exact", head: true }).eq("event_id", r.e.id).eq("status", "accepted"),
    admin.from("organizations").select("name").eq("id", r.e.org_id).maybeSingle(),
  ]);
  const no = canMessageEventAccepted(r.e, count ?? 0);
  if (no) return fail(no);
  const res = await messageEventAccepted(r.g.s.userId, r.e.id, r.e.title, org?.name ?? "La organización", p.data.message);
  refresh(r.e.id);
  return res;
}
