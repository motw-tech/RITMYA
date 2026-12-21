"use server";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { announceEvent } from "@/lib/push/broadcast";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { permissionError } from "@/lib/admin-permissions";
import { audit } from "@/lib/audit";
import { dbErrorMessage } from "@/lib/db";
import { notifyOrg } from "@/lib/notify";
import { canCancelEvent, canPublishEvent, EVENT_LIMITS, MIN_EVENT_REASON } from "@/lib/events";
import { cancelEvent, orgEventHref } from "@/lib/event-flow";

/** Revisión de eventos por Ritmya: publicar, devolver con nota a la organización y cancelar. Permiso platform.manage. */
type R = { ok: boolean; error?: string; info?: string };
const uuid = z.string().uuid();

function refresh(id: string) {
  revalidatePath("/app/admin/eventos");
  revalidatePath(`/app/admin/eventos/${id}`);
  revalidatePath("/app/admin", "layout");
  revalidatePath("/app/artista", "layout");
  revalidatePath("/app/creador/eventos");
}

async function guard() {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "platform.manage");
  return denied ? { error: denied } : { s };
}

/**
 * Publica un evento en revisión: los creadores aprobados ya lo ven y pueden apuntarse. `version` es el updated_at de lo
 * que ha revisado el admin (LOG-03 de la auditoría final): si la organización lo ha cambiado después, no se publica.
 */
export async function publishEvent(input: { id: string; version?: string }): Promise<R> {
  const g = await guard();
  if ("error" in g) return { ok: false, error: g.error };
  const p = z.object({ id: uuid, version: z.string().min(10).max(40).optional() }).safeParse(input);
  if (!p.success) return { ok: false, error: "Datos no válidos" };
  const admin = createAdminClient();
  const { data: e, error: readError } = await admin.from("events").select("id, status, starts_at, apply_by, spots, description, updated_at").eq("id", p.data.id).maybeSingle();
  if (readError) return { ok: false, error: dbErrorMessage(readError) };
  if (!e) return { ok: false, error: "Evento no encontrado." };
  const CHANGED = "La organización ha cambiado el evento después de que lo abrieras: recarga y revisa la versión nueva.";
  if (p.data.version && new Date(p.data.version).getTime() !== new Date(e.updated_at).getTime()) return { ok: false, error: CHANGED };
  const no = canPublishEvent(e);
  if (no) return { ok: false, error: e.status === "pending_review" ? `${no} Devuélveselo a la organización.` : no };
  const now = new Date().toISOString();
  const { data: rows, error } = await admin.from("events").update({ status: "published", review_note: null, published_at: now, published_by: g.s.userId }).eq("id", e.id).eq("status", "pending_review").eq("updated_at", e.updated_at).select("id, title, org_id");
  if (error) return { ok: false, error: dbErrorMessage(error) };
  const ev = rows?.[0];
  if (!ev) return { ok: false, error: p.data.version ? CHANGED : "El evento ya no está en revisión o acaba de cambiar: recarga." };
  await audit(g.s.userId, "event.published", "event", ev.id);
  await notifyOrg(ev.org_id, `Evento publicado: ${ev.title}`, `Ritmya ha revisado y publicado «${ev.title}». Los creadores ya pueden verlo y apuntarse; te avisamos de cada solicitud.`, orgEventHref(ev.id), { kind: "event" });
  // Aviso a los creadores aprobados (B2), como al publicar una campaña.
  after(() => announceEvent(ev.id));
  refresh(ev.id);
  return { ok: true, info: "Publicado. Avisamos a la organización y a los creadores." };
}

/** Devuelve el evento a la organización (vuelve a borrador) con lo que tiene que cambiar. */
export async function returnEvent(input: { id: string; note: string }): Promise<R> {
  const g = await guard();
  if ("error" in g) return { ok: false, error: g.error };
  const p = z.object({ id: uuid, note: z.string().trim().min(MIN_EVENT_REASON, "Explica qué tienen que cambiar").max(EVENT_LIMITS.reviewNote, `Nota: máximo ${EVENT_LIMITS.reviewNote} caracteres`) }).safeParse(input);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Datos no válidos" };
  const admin = createAdminClient();
  const { data: rows, error } = await admin.from("events").update({ status: "draft", review_note: p.data.note }).eq("id", p.data.id).eq("status", "pending_review").select("id, title, org_id");
  if (error) return { ok: false, error: dbErrorMessage(error) };
  const ev = rows?.[0];
  if (!ev) return { ok: false, error: "El evento ya no está en revisión." };
  await audit(g.s.userId, "event.returned", "event", ev.id, { note: p.data.note });
  await notifyOrg(ev.org_id, `Cambios pedidos en ${ev.title}`, `Antes de publicar «${ev.title}», Ritmya te pide: ${p.data.note}`, `${orgEventHref(ev.id)}/editar`, { kind: "event" });
  refresh(ev.id);
  return { ok: true, info: "Devuelto a la organización con tu nota." };
}

/** Cancela el evento con motivo: avisa a la organización y a los creadores aceptados. */
export async function cancelEventAdmin(input: { id: string; reason: string }): Promise<R> {
  const g = await guard();
  if ("error" in g) return { ok: false, error: g.error };
  const p = z.object({ id: uuid, reason: z.string().trim().min(MIN_EVENT_REASON, `Escribe el motivo (mínimo ${MIN_EVENT_REASON} caracteres)`).max(EVENT_LIMITS.reason, `Motivo: máximo ${EVENT_LIMITS.reason} caracteres`) }).safeParse(input);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Datos no válidos" };
  const { data: e } = await createAdminClient().from("events").select("id, status, starts_at").eq("id", p.data.id).maybeSingle();
  if (!e) return { ok: false, error: "Evento no encontrado." };
  const no = canCancelEvent(e);
  if (no) return { ok: false, error: no };
  const r = await cancelEvent(g.s.userId, "admin", e.id, p.data.reason);
  if (r.ok) await audit(g.s.userId, "event.cancelled", "event", e.id, { reason: p.data.reason });
  refresh(e.id);
  return r;
}
