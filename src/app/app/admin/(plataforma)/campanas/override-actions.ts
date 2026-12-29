"use server";
/**
 * Salidas de Ritmya (21/12/2026: «desde admin debe existir libertad absoluta… no se debe bloquear ningún flujo de
 * forma permanente»). Cada una pide un motivo, queda en Actividad (las funciones admin_* de
 * 20261229100000_admin_sin_bloqueos.sql) y avisa al creador cuando le afecta.
 */
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { permissionError } from "@/lib/admin-permissions";
import { dbErrorMessage, reportError } from "@/lib/db";
import { audit } from "@/lib/audit";
import { creatorNetCents, fromOrgPrice } from "@/lib/economics";
import { FORMAT_INFO, FORMATS } from "@/lib/campaign-formats";
import { formatMoney } from "@/lib/pricing";
import { campaignServicePct } from "@/lib/campaign-service";
import { reverseVideoApproval } from "@/lib/campaign-flow";
import { addCreatorNotice, pushCreatorNotice } from "@/lib/creator-notices";
import { sendEmail, simpleMail } from "@/lib/email";
import { notifyOrg, userContact } from "@/lib/notify";
import { siteUrl } from "@/lib/env";
import { formatDateEs, formatDateTimeEs } from "@/lib/dates";
import { madridLocalToIso } from "@/lib/events";

export interface OverrideResult {
  ok: boolean;
  error?: string;
  info?: string;
}
const fail = (error: string): OverrideResult => ({ ok: false, error });
const id = z.string().uuid("Id no válido");
const reason = z.string().trim().min(3, "Escribe el motivo (queda en Actividad).").max(500, "Motivo: máximo 500 caracteres.");

async function guard(money = false) {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "platform.manage") ?? (money ? permissionError(s.profile, "money.adjust") : null);
  return { s, denied };
}

function refresh(campaignId: string) {
  revalidatePath(`/app/admin/campanas/${campaignId}`);
  revalidatePath("/app/admin/campanas");
  revalidatePath("/app/artista", "layout");
  revalidatePath("/app/creador", "layout");
}

/** Aviso al creador: en su panel y por email (o al móvil si no tiene email). Un fallo no deshace la acción. */
async function tellCreator(creatorId: string, subject: string, text: string, campaignId: string): Promise<void> {
  const href = `/app/creador/campanas/${campaignId}`;
  try {
    await addCreatorNotice(creatorId, { title: subject, body: text, href, kind: "campaign" });
    const to = await userContact(creatorId);
    if (to.email) await sendEmail(simpleMail(to.email, subject, text, { label: "Ver la campaña", href: `${siteUrl()}${href}` }, "admin.override"), { creator_id: creatorId });
    else await pushCreatorNotice(creatorId, { title: subject, body: text, href });
  } catch (e) {
    reportError("override: aviso al creador", e, { creatorId, campaignId });
  }
}

async function campaignName(campaignId: string): Promise<string> {
  const { data } = await createAdminClient().from("campaigns").select("name").eq("id", campaignId).maybeSingle();
  return data?.name ?? "la campaña";
}

/** 1, 2, 8. Meter (o volver a meter) a un creador, sin fecha de fin, máximo de creadores, pausa ni rango. */
export async function readmitCreatorAdmin(input: { application_id: string; campaign_id: string; price_eur?: number | null; reason: string }): Promise<OverrideResult> {
  const { s, denied } = await guard();
  if (denied) return fail(denied);
  const p = z.object({ application_id: id, campaign_id: id, price_eur: z.number().min(1, "Mínimo 1 €.").max(100000).nullable().optional(), reason }).safeParse(input);
  if (!p.success) return fail(p.error.issues[0]?.message ?? "Datos no válidos.");
  const admin = createAdminClient();
  const { data: app } = await admin.from("campaign_applications").select("campaign_id, campaigns(organizations(service_pct))").eq("id", p.data.application_id).maybeSingle();
  if (!app || app.campaign_id !== p.data.campaign_id) return fail("Esa propuesta no es de esta campaña.");
  // El precio se escribe como lo ve el artista (con su % de servicio) y se guarda en neto, como la contraoferta.
  const cents = p.data.price_eur != null ? fromOrgPrice(Math.round(p.data.price_eur * 100), await campaignServicePct(app.campaign_id, Number(app.campaigns?.organizations?.service_pct ?? 0))) : null;
  const { data, error } = await admin.rpc("admin_readmit_application", { p_application: p.data.application_id, p_actor: s.userId, p_cents: cents as number, p_reason: p.data.reason });
  if (error) return fail(dbErrorMessage(error));
  const r = data as { creator_id: string; campaign_id: string; campaign_status: string };
  const name = await campaignName(r.campaign_id);
  await tellCreator(r.creator_id, `Estás dentro · ${name}`, `Ritmya te ha metido en la campaña «${name}». Entra para ver tu plazo y enviar tu vídeo.`, r.campaign_id);
  refresh(r.campaign_id);
  const closed = r.campaign_status === "finished" || r.campaign_status === "cancelled";
  return { ok: true, info: closed ? "Dentro. La campaña está cerrada: reábrela con una fecha de fin nueva para que pueda enviar su vídeo." : "Dentro. Se lo hemos dicho al creador." };
}

/**
 * Otro vídeo para quien ya está dentro («pack de 2 vídeos», 29/12/2026): cuántos, a qué precio, en qué formato y con
 * cuántos días. Lo reserva en el presupuesto de la campaña y se lo dice al creador y al artista.
 */
export async function offerVideosAdmin(input: { application_id: string; campaign_id: string; count: number; price_eur: number; format: string | null; days: number; reason: string }): Promise<OverrideResult> {
  const { s, denied } = await guard();
  if (denied) return fail(denied);
  const p = z.object({
    application_id: id,
    campaign_id: id,
    count: z.number({ error: "Indica cuántos vídeos." }).int("Indica cuántos vídeos.").min(1, "Como mínimo, 1 vídeo.").max(10, "Como mucho, 10 vídeos."),
    price_eur: z.number({ error: "Indica el precio por vídeo." }).min(1, "Mínimo 1 €.").max(100000),
    format: z.enum(FORMATS).nullable(),
    days: z.number({ error: "Indica los días para entregarlo." }).int("Días enteros.").min(1, "Como mínimo, 1 día.").max(90, "Como mucho, 90 días."),
    reason,
  }).safeParse(input);
  if (!p.success) return fail(p.error.issues[0]?.message ?? "Datos no válidos.");
  const admin = createAdminClient();
  const { data: app } = await admin.from("campaign_applications").select("campaign_id, markup_pct, creator_fee_pct, campaigns(organizations(service_pct))").eq("id", p.data.application_id).maybeSingle();
  if (!app || app.campaign_id !== p.data.campaign_id) return fail("Ese creador no es de esta campaña.");
  // El precio se escribe como lo ve el artista y se guarda en neto, como al meterle en la campaña.
  const cents = fromOrgPrice(Math.round(p.data.price_eur * 100), await campaignServicePct(app.campaign_id, Number(app.campaigns?.organizations?.service_pct ?? 0)));
  if (cents == null) return fail("Precio no válido.");
  const { data, error } = await admin.rpc("admin_offer_videos", { p_application: p.data.application_id, p_actor: s.userId, p_count: p.data.count, p_cents: cents, p_format: p.data.format ?? "", p_days: p.data.days, p_reason: p.data.reason });
  if (error) return fail(dbErrorMessage(error));
  const r = data as { creator_id: string; campaign_id: string; org_id: string; campaign_name: string; deadline_at: string };
  const n = p.data.count;
  const videos = n === 1 ? "otro vídeo" : `${n} vídeos más`;
  const what = p.data.format ? ` (${FORMAT_INFO[p.data.format].label.toLowerCase()})` : "";
  const until = formatDateTimeEs(r.deadline_at);
  const net = formatMoney(creatorNetCents(cents, app.markup_pct, app.creator_fee_pct));
  await tellCreator(r.creator_id, `Queremos ${videos} tuyo${n === 1 ? "" : "s"} · ${r.campaign_name}`, `Ritmya te ofrece hacer ${videos}${what} en «${r.campaign_name}». Recibirás ${net}${n === 1 ? "" : " por cada uno"}. Tienes hasta el ${until}. Si no te interesa, no tienes que hacer nada: lo que ya entregaste no cambia.`, r.campaign_id);
  try {
    const { data: cr } = await admin.from("creators").select("display_name").eq("user_id", r.creator_id).maybeSingle();
    await notifyOrg(r.org_id, `${n === 1 ? "Otro vídeo" : `${n} vídeos más`} de ${cr?.display_name ?? "un creador"} · ${r.campaign_name}`, `Ritmya ha pactado ${videos}${what} con ${cr?.display_name ?? "un creador"} en «${r.campaign_name}» a ${formatMoney(Math.round(p.data.price_eur * 100))} por vídeo. Queda reservado en el presupuesto y lo revisas como los demás.`, `/app/artista/campanas/${r.campaign_id}?t=creadores`, { email: false });
  } catch (e) {
    reportError("ofrecer otro vídeo: aviso al artista", e, { campaignId: r.campaign_id });
  }
  refresh(r.campaign_id);
  return { ok: true, info: `Hecho: puede enviar ${videos} hasta el ${until}. Se lo hemos dicho al creador y al artista.` };
}

/** 3, 7. Nueva fecha de fin (sin el tope de un mes); si estaba terminada o cancelada, se reabre. */
export async function setCampaignEndAdmin(input: { campaign_id: string; end_date: string; reason: string }): Promise<OverrideResult> {
  const { s, denied } = await guard();
  if (denied) return fail(denied);
  const p = z.object({ campaign_id: id, end_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Elige la fecha de fin."), reason }).safeParse(input);
  if (!p.success) return fail(p.error.issues[0]?.message ?? "Datos no válidos.");
  const { data, error } = await createAdminClient().rpc("admin_set_campaign_end", { p_campaign: p.data.campaign_id, p_actor: s.userId, p_end: p.data.end_date, p_reason: p.data.reason });
  if (error) return fail(dbErrorMessage(error));
  const r = data as { from_status: string; status: string; prizes_settled: boolean };
  refresh(p.data.campaign_id);
  const reopened = r.from_status !== r.status;
  const info = reopened
    ? `Campaña reabierta hasta el ${formatDateEs(p.data.end_date)}. Quien se dio de baja al cerrarla sigue fuera: mételo desde «Propuestas › Cerradas».${r.prizes_settled ? " Ojo: la bolsa de premios ya se repartió y no se vuelve a repartir." : ""}`
    : `Fecha de fin: ${formatDateEs(p.data.end_date)}.`;
  return { ok: true, info };
}

/** 4. Anular una aprobación sin límite de tiempo (el mismo dinero que cuando anula la organización). */
export async function reverseVideoAdmin(input: { video_id: string; campaign_id: string; reason: string }): Promise<OverrideResult> {
  const { s, denied } = await guard(true);
  if (denied) return fail(denied);
  const p = z.object({ video_id: id, campaign_id: id, reason }).safeParse(input);
  if (!p.success) return fail(p.error.issues[0]?.message ?? "Datos no válidos.");
  const { data: v } = await createAdminClient().from("campaign_videos").select("campaign_id").eq("id", p.data.video_id).maybeSingle();
  if (!v || v.campaign_id !== p.data.campaign_id) return fail("Ese vídeo no es de esta campaña.");
  const r = await reverseVideoApproval(s.userId, p.data.video_id, p.data.reason, "admin");
  if (!r.ok) return fail(r.error ?? "No se ha podido anular.");
  refresh(p.data.campaign_id);
  return { ok: true, info: r.info };
}

/** 5. Un vídeo rechazado o anulado vuelve a «en revisión». */
export async function reopenVideoAdmin(input: { video_id: string; campaign_id: string; reason: string }): Promise<OverrideResult> {
  const { s, denied } = await guard();
  if (denied) return fail(denied);
  const p = z.object({ video_id: id, campaign_id: id, reason }).safeParse(input);
  if (!p.success) return fail(p.error.issues[0]?.message ?? "Datos no válidos.");
  const admin = createAdminClient();
  const { data: v } = await admin.from("campaign_videos").select("campaign_id").eq("id", p.data.video_id).maybeSingle();
  if (!v || v.campaign_id !== p.data.campaign_id) return fail("Ese vídeo no es de esta campaña.");
  const { data, error } = await admin.rpc("admin_reopen_video", { p_video: p.data.video_id, p_actor: s.userId, p_reason: p.data.reason });
  if (error) return fail(dbErrorMessage(error));
  const r = data as { creator_id: string; campaign_id: string };
  const name = await campaignName(r.campaign_id);
  await tellCreator(r.creator_id, `Tu vídeo vuelve a revisión · ${name}`, `Ritmya ha vuelto a poner en revisión tu vídeo de «${name}». Te avisamos cuando se decida.`, r.campaign_id);
  refresh(r.campaign_id);
  return { ok: true, info: "El vídeo vuelve a estar en revisión: apruébalo, pide cambios o recházalo." };
}

/** 9. Colaboraciones: el paso en curso y su plazo, sin el «una sola vez». */
export async function setCollabStageAdmin(input: { application_id: string; campaign_id: string; stage: string; due: string; reason: string }): Promise<OverrideResult> {
  const { s, denied } = await guard();
  if (denied) return fail(denied);
  const p = z.object({ application_id: id, campaign_id: id, stage: z.enum(["script", "draft", "publish"]), due: z.string().trim(), reason }).safeParse(input);
  if (!p.success) return fail(p.error.issues[0]?.message ?? "Datos no válidos.");
  const due = madridLocalToIso(p.data.due);
  if (!due) return fail("Escribe una fecha y hora válidas.");
  const admin = createAdminClient();
  const { data: a } = await admin.from("campaign_applications").select("campaign_id").eq("id", p.data.application_id).maybeSingle();
  if (!a || a.campaign_id !== p.data.campaign_id) return fail("Ese creador no está en esta campaña.");
  const { data, error } = await admin.rpc("admin_set_collab_stage", { p_application: p.data.application_id, p_actor: s.userId, p_stage: p.data.stage, p_due: due, p_reason: p.data.reason });
  if (error) return fail(dbErrorMessage(error));
  const r = data as { creator_id: string; campaign_id: string };
  const name = await campaignName(r.campaign_id);
  const what = { script: "el guion", draft: "el borrador", publish: "publicar el vídeo y pegar el enlace" }[p.data.stage];
  await tellCreator(r.creator_id, `Nuevo plazo · ${name}`, `Ritmya ha actualizado tu colaboración «${name}»: ahora toca ${what}. Tienes hasta el ${formatDateTimeEs(due)}.`, r.campaign_id);
  refresh(r.campaign_id);
  return { ok: true, info: "Paso y plazo guardados. Se lo hemos dicho al creador." };
}

/** 9. Colaboraciones: Ritmya aprueba el guion o el borrador, o pide cambios (decide_collab_step, como el artista). */
export async function decideCollabStepAdmin(input: { step_id: string; campaign_id: string; approve: boolean; comment?: string }): Promise<OverrideResult> {
  const { s, denied } = await guard();
  if (denied) return fail(denied);
  const p = z.object({ step_id: id, campaign_id: id, approve: z.boolean(), comment: z.string().trim().max(2000).optional() }).safeParse(input);
  if (!p.success) return fail(p.error.issues[0]?.message ?? "Datos no válidos.");
  if (!p.data.approve && (p.data.comment ?? "").length < 3) return fail("Explica qué cambiar: se lo enviamos al creador.");
  const admin = createAdminClient();
  const { data: step } = await admin.from("collab_steps").select("campaign_id").eq("id", p.data.step_id).maybeSingle();
  if (!step || step.campaign_id !== p.data.campaign_id) return fail("Ese paso no es de esta campaña.");
  const { data, error } = await admin.rpc("decide_collab_step", { p_step: p.data.step_id, p_actor: s.userId, p_approve: p.data.approve, p_comment: p.data.comment ?? "" });
  if (error) return fail(dbErrorMessage(error));
  const r = data as { creator_id: string; campaign_id: string; kind: "script" | "draft"; stage: string };
  const name = await campaignName(r.campaign_id);
  const noun = r.kind === "script" ? "guion" : "borrador";
  await tellCreator(
    r.creator_id,
    p.data.approve ? `${noun === "guion" ? "Guion" : "Borrador"} aprobado · ${name}` : `Cambios en tu ${noun} · ${name}`,
    p.data.approve
      ? r.stage === "publish" ? `Ritmya ha aprobado tu borrador de «${name}». Ya puedes publicarlo: tienes 24 h para hacerlo y pegar el enlace.` : `Ritmya ha aprobado tu guion de «${name}». Ahora graba el borrador y súbelo: tienes 24 h.`
      : `Ritmya pide cambios en tu ${noun} de «${name}»: ${p.data.comment}. Tienes 24 h para enviarlo de nuevo.`,
    r.campaign_id,
  );
  await audit(s.userId, "collab.step_decided_by_admin", "campaign", r.campaign_id, { step: p.data.step_id, approve: p.data.approve });
  refresh(r.campaign_id);
  return { ok: true, info: p.data.approve ? "Aprobado. Se lo hemos dicho al creador." : "Cambios pedidos. Se lo hemos dicho al creador." };
}
