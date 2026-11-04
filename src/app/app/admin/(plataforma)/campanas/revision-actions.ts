"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { notifyOrg } from "@/lib/campaign-flow";
import { CHANGE_REQUEST_FIELDS, FIELD_LABEL, type ChangeField } from "@/lib/campaign-form";
import { dbErrorMessage, logActivity } from "@/lib/db";
import type { TablesUpdate } from "@/lib/database.types";

/**
 * Bandeja del admin para lo que proponen las organizaciones (#144, #48): campañas nuevas o editadas en revisión,
 * propuestas de cambios sobre campañas publicadas y ampliaciones de bolsa pendientes de ingreso.
 */
type R = { ok: boolean; error?: string; info?: string };
const uuid = z.string().uuid();
const note = z.string().trim().max(1000).optional();

function refresh(campaignId: string) {
  revalidatePath("/app/admin");
  revalidatePath(`/app/admin/campanas/${campaignId}`);
  revalidatePath("/app/admin/campanas");
  revalidatePath("/app/artista", "layout");
  revalidatePath("/app/creador/campanas");
}

/** Publica una campaña propuesta por la organización (ya la aprobó al proponerla): pasa a «Aprobada». */
export async function approveCampaignReview(input: { id: string }): Promise<R> {
  const s = await requireRole("admin");
  const p = z.object({ id: uuid }).safeParse(input);
  if (!p.success) return { ok: false, error: "Datos no válidos" };
  const admin = createAdminClient();
  const { data: rows, error } = await admin.from("campaigns").update({ status: "approved", review_note: null }).eq("id", p.data.id).eq("status", "pending_review").select("id, name, org_id, submitted_by");
  if (error) return { ok: false, error: dbErrorMessage(error) };
  const c = rows?.[0];
  if (!c) return { ok: false, error: "La campaña ya no está en revisión." };
  // La organización la aprobó al enviarla: queda registrada como decisión suya.
  if (c.submitted_by) await admin.from("campaigns").update({ org_decided_by: c.submitted_by, org_decided_at: new Date().toISOString() }).eq("id", c.id);
  await logActivity(s.userId, "campaign.review_approved", "campaign", c.id);
  await notifyOrg(c.org_id, `Campaña publicada: ${c.name}`, `Viralizamos ha revisado y publicado «${c.name}». Los creadores ya pueden verla y proponer su precio.`, `/app/artista/campanas/${c.id}`, { kind: "campaign_published" });
  refresh(c.id);
  return { ok: true, info: "Publicada. Avisamos a la organización." };
}

/** Devuelve la campaña a la organización con lo que tiene que cambiar (sigue en revisión). */
export async function returnCampaignReview(input: { id: string; note: string }): Promise<R> {
  const s = await requireRole("admin");
  const p = z.object({ id: uuid, note: z.string().trim().min(5, "Explica qué tienen que cambiar").max(1000) }).safeParse(input);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Datos no válidos" };
  const admin = createAdminClient();
  const { data: rows, error } = await admin.from("campaigns").update({ review_note: p.data.note }).eq("id", p.data.id).eq("status", "pending_review").select("id, name, org_id");
  if (error) return { ok: false, error: dbErrorMessage(error) };
  const c = rows?.[0];
  if (!c) return { ok: false, error: "La campaña ya no está en revisión." };
  await logActivity(s.userId, "campaign.review_returned", "campaign", c.id, { note: p.data.note });
  await notifyOrg(c.org_id, `Cambios pedidos en ${c.name}`, `Antes de publicar «${c.name}», Viralizamos te pide: ${p.data.note}`, `/app/artista/campanas/${c.id}/editar`, { kind: "campaign_returned" });
  refresh(c.id);
  return { ok: true, info: "Devuelta a la organización con tus comentarios." };
}

/** Aplica (o rechaza) una propuesta de cambios sobre una campaña publicada. */
export async function decideChangeRequest(input: { id: string; approve: boolean; note?: string }): Promise<R> {
  const s = await requireRole("admin");
  const p = z.object({ id: uuid, approve: z.boolean(), note }).safeParse(input);
  if (!p.success) return { ok: false, error: "Datos no válidos" };
  const admin = createAdminClient();
  const { data: r } = await admin.from("campaign_change_requests").select("*").eq("id", p.data.id).maybeSingle();
  if (!r || r.status !== "pending") return { ok: false, error: "Esta propuesta ya no está pendiente." };
  const { data: c } = await admin.from("campaigns").select("id, name, org_id, status").eq("id", r.campaign_id).maybeSingle();
  if (!c) return { ok: false, error: "Campaña no encontrada." };
  const now = new Date().toISOString();
  const changes = r.changes as Record<string, { from: unknown; to: unknown }>;
  if (p.data.approve) {
    if (c.status === "finished" || c.status === "cancelled") return { ok: false, error: "La campaña está cerrada." };
    const patch: Record<string, unknown> = {};
    for (const k of CHANGE_REQUEST_FIELDS) if (k in changes) patch[k] = changes[k].to ?? null;
    const { error } = await admin.from("campaigns").update(patch as TablesUpdate<"campaigns">).eq("id", c.id);
    if (error) return { ok: false, error: dbErrorMessage(error) };
  }
  const { data: rows, error } = await admin.from("campaign_change_requests").update({ status: p.data.approve ? "approved" : "rejected", decided_by: s.userId, decided_at: now, admin_note: p.data.note || null }).eq("id", r.id).eq("status", "pending").select("id");
  if (error) return { ok: false, error: dbErrorMessage(error) };
  if (!rows?.length) return { ok: false, error: "Esta propuesta acaba de cambiar." };
  const fields = Object.keys(changes).map((k) => FIELD_LABEL[k as ChangeField] ?? k).join(", ");
  await logActivity(s.userId, p.data.approve ? "campaign.changes_approved" : "campaign.changes_rejected", "campaign", c.id, { request: r.id, changes, note: p.data.note });
  await notifyOrg(c.org_id, p.data.approve ? `Cambios aplicados en ${c.name}` : `Cambios no aplicados en ${c.name}`, p.data.approve ? `Viralizamos ha aplicado tus cambios (${fields}) en «${c.name}».` : `Viralizamos no ha aplicado tus cambios (${fields}) en «${c.name}»${p.data.note ? `: ${p.data.note}` : "."}`, `/app/artista/campanas/${c.id}`, { kind: "campaign_changes" });
  refresh(c.id);
  return { ok: true, info: p.data.approve ? "Cambios aplicados." : "Propuesta rechazada." };
}

/** Aplica una ampliación de bolsa pendiente aunque falte saldo (p. ej. con crédito acordado) o la anula. */
export async function decideBudgetRequest(input: { id: string; apply: boolean }): Promise<R> {
  const s = await requireRole("admin");
  const p = z.object({ id: uuid, apply: z.boolean() }).safeParse(input);
  if (!p.success) return { ok: false, error: "Datos no válidos" };
  const admin = createAdminClient();
  const { data: r } = await admin.from("campaign_budget_requests").select("id, org_id, campaign_id, status").eq("id", p.data.id).maybeSingle();
  if (!r || r.status !== "pending") return { ok: false, error: "Esta ampliación ya no está pendiente." };
  const { data, error } = p.data.apply
    ? await admin.rpc("apply_budget_requests", { p_org: r.org_id, p_actor: s.userId, p_request: r.id, p_force: true })
    : await admin.rpc("cancel_budget_request", { p_request: r.id, p_actor: s.userId }).then((x) => ({ data: x.error ? null : 0, error: x.error }));
  if (error) return { ok: false, error: dbErrorMessage(error) };
  refresh(r.campaign_id);
  return { ok: true, info: p.data.apply ? (data ? "Ampliación aplicada." : "No se pudo aplicar (la campaña ya no la admite).") : "Ampliación anulada." };
}
