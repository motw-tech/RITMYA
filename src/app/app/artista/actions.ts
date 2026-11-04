"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { assertMember } from "@/lib/orgs";
import { adminEmails, contactNotificationMail, sendEmail } from "@/lib/email";
import { campaignBudget, decideApplication, orgBalance, reviewVideo } from "@/lib/campaign-flow";
import { formatMoney } from "@/lib/pricing";
import { dbErrorMessage, logActivity } from "@/lib/db";
import type { TablesUpdate } from "@/lib/database.types";

export interface Result {
  ok: boolean;
  error?: string;
  info?: string;
}
const fail = (error: string): Result => ({ ok: false, error });

const log = (actorId: string, action: string, objectId: string, details?: Record<string, unknown>) => logActivity(actorId, action, "campaign", objectId, details);

/**
 * Saldo libre de la organización para una campaña nueva: saldo − lo que aún pueden gastar las demás campañas
 * abiertas (bolsa − gastado). Sirve para avisar al aprobar una campaña cuya bolsa no está cubierta (#41).
 */
async function freeBalanceFor(orgId: string, exceptCampaign: string): Promise<number> {
  const admin = createAdminClient();
  const [balance, { data: open }] = await Promise.all([orgBalance(orgId), admin.from("campaigns").select("id, budget_cents").eq("org_id", orgId).in("status", ["approved", "active", "paused"]).neq("id", exceptCampaign)]);
  let committed = 0;
  for (const c of open ?? []) {
    if (c.budget_cents == null) continue;
    const b = await campaignBudget(c.id);
    committed += Math.max(0, c.budget_cents - b.spent_cents);
  }
  return balance - committed;
}

/** Aprobar, cancelar o añadir detalles a una campaña de la organización. */
export async function decideCampaign(input: { campaign_id: string; decision: "approve" | "cancel" | "note"; note?: string }): Promise<Result> {
  const s = await requireRole("artist");
  const p = z.object({ campaign_id: z.string().uuid(), decision: z.enum(["approve", "cancel", "note"]), note: z.string().trim().max(3000).optional() }).safeParse(input);
  if (!p.success) return fail("Datos no válidos.");
  const admin = createAdminClient();
  const { data: c } = await admin.from("campaigns").select("id, org_id, name, status, org_note, budget_cents").eq("id", p.data.campaign_id).maybeSingle();
  if (!c) return fail("Campaña no encontrada.");
  try {
    await assertMember(s.userId, c.org_id);
  } catch (e) {
    return fail(e instanceof Error ? e.message : "Sin permiso");
  }
  const now = new Date().toISOString();
  const patch: TablesUpdate<"campaigns"> = {};
  if (p.data.decision === "approve") {
    if (c.status !== "pending_approval" && c.status !== "paused") return fail("Esta campaña no está pendiente de aprobación.");
    patch.status = "approved";
    patch.org_decided_by = s.userId;
    patch.org_decided_at = now;
  } else if (p.data.decision === "cancel") {
    if (c.status === "finished" || c.status === "cancelled") return fail("La campaña ya está cerrada.");
    patch.status = "cancelled";
    patch.org_decided_by = s.userId;
    patch.org_decided_at = now;
  }
  if (p.data.note !== undefined) patch.org_note = p.data.note || null;
  const { error } = await admin.from("campaigns").update(patch).eq("id", c.id);
  if (error) return fail(dbErrorMessage(error));
  await log(s.userId, `campaign.org_${p.data.decision}`, c.id, { note: p.data.note });
  let info: string | undefined;
  if (p.data.decision === "approve" && c.budget_cents != null) {
    const free = await freeBalanceFor(c.org_id, c.id);
    if (c.budget_cents > free) info = `Ojo: la bolsa de esta campaña (${formatMoney(c.budget_cents)}) supera tu saldo libre (${formatMoney(Math.max(free, 0))}). Los vídeos solo se pueden aprobar con saldo: añade saldo antes de que lleguen.`;
  }
  const admins = adminEmails();
  if (admins.length && p.data.decision !== "note") {
    await sendEmail(contactNotificationMail(admins, { name: s.profile.full_name ?? s.email, email: s.email, kind: `campaña ${p.data.decision === "approve" ? "aprobada" : "cancelada"}`, message: `«${c.name}»${p.data.note ? `\n\n${p.data.note}` : ""}` }));
  }
  revalidatePath("/app/artista", "layout");
  revalidatePath(`/app/admin/campanas/${c.id}`);
  revalidatePath("/app/creador/campanas");
  return { ok: true, info };
}

const url = z.string().trim().url().max(300).or(z.literal("")).optional();
export async function updateMyOrg(input: { org_id: string; name: string; spotify_url?: string; instagram_url?: string; tiktok_url?: string; website?: string; contact_email?: string; contact_phone?: string; fiscal_name?: string; fiscal_id?: string; fiscal_address?: string }): Promise<Result> {
  const s = await requireRole("artist");
  const p = z
    .object({
      org_id: z.string().uuid(),
      name: z.string().trim().min(2).max(120),
      spotify_url: url,
      instagram_url: url,
      tiktok_url: url,
      website: url,
      contact_email: z.string().trim().email().or(z.literal("")).optional(),
      contact_phone: z.string().trim().max(40).optional(),
      fiscal_name: z.string().trim().max(200).optional(),
      fiscal_id: z.string().trim().max(40).optional(),
      fiscal_address: z.string().trim().max(300).optional(),
    })
    .safeParse(input);
  if (!p.success) return fail("Revisa los campos (los enlaces con https://).");
  try {
    await assertMember(s.userId, p.data.org_id);
  } catch (e) {
    return fail(e instanceof Error ? e.message : "Sin permiso");
  }
  const admin = createAdminClient();
  const d = p.data;
  const { error } = await admin
    .from("organizations")
    .update({ name: d.name, spotify_url: d.spotify_url || null, instagram_url: d.instagram_url || null, tiktok_url: d.tiktok_url || null, website: d.website || null, contact_email: d.contact_email || null, contact_phone: d.contact_phone || null, fiscal_name: d.fiscal_name || null, fiscal_id: d.fiscal_id || null, fiscal_address: d.fiscal_address || null, updated_at: new Date().toISOString() })
    .eq("id", d.org_id);
  if (error) return fail(dbErrorMessage(error));
  revalidatePath("/app/artista", "layout");
  return { ok: true };
}

export async function requestTeammate(input: { org_id: string; name: string; email: string }): Promise<Result> {
  const s = await requireRole("artist");
  const p = z.object({ org_id: z.string().uuid(), name: z.string().trim().min(2).max(120), email: z.string().trim().email() }).safeParse(input);
  if (!p.success) return fail("Nombre y email válidos.");
  try {
    await assertMember(s.userId, p.data.org_id);
  } catch (e) {
    return fail(e instanceof Error ? e.message : "Sin permiso");
  }
  const admins = adminEmails();
  const admin = createAdminClient();
  const { data: org } = await admin.from("organizations").select("name").eq("id", p.data.org_id).maybeSingle();
  await admin.from("contact_messages").insert({ name: s.profile.full_name ?? s.email, email: s.email, kind: "invitar al equipo", message: `${org?.name ?? "Organización"}: dar acceso a ${p.data.name} (${p.data.email}).` });
  if (admins.length) await sendEmail(contactNotificationMail(admins, { name: s.profile.full_name ?? s.email, email: s.email, kind: "invitar al equipo", message: `${org?.name ?? "Organización"}: dar acceso a ${p.data.name} (${p.data.email}). Admin → Artistas → ${org?.name ?? ""} → Invitar.` }));
  return { ok: true };
}

/* ---------- Propuestas de creadores ---------- */
export async function decideProposal(input: { application_id: string; action: "accept" | "counter" | "reject"; counter_eur?: number; note?: string }): Promise<Result> {
  const s = await requireRole("artist");
  const p = z.object({ application_id: z.string().uuid(), action: z.enum(["accept", "counter", "reject"]), counter_eur: z.number().min(1).max(100000).optional(), note: z.string().trim().max(500).optional() }).safeParse(input);
  if (!p.success) return fail("Datos no válidos.");
  const admin = createAdminClient();
  const { data: app } = await admin.from("campaign_applications").select("campaign_id").eq("id", p.data.application_id).maybeSingle();
  const { data: c } = app ? await admin.from("campaigns").select("org_id").eq("id", app.campaign_id).maybeSingle() : { data: null };
  if (!app || !c) return fail("Propuesta no encontrada.");
  try {
    await assertMember(s.userId, c.org_id);
  } catch (e) {
    return fail(e instanceof Error ? e.message : "Sin permiso");
  }
  const r = await decideApplication(s.userId, "org", p.data.application_id, p.data.action === "counter" ? { action: "counter", counter_cents: Math.round((p.data.counter_eur ?? 0) * 100), note: p.data.note } : p.data.action === "reject" ? { action: "reject", note: p.data.note } : { action: "accept" });
  if (!r.ok) return fail(r.error ?? "Error");
  revalidatePath("/app/artista", "layout");
  revalidatePath(`/app/admin/campanas/${app.campaign_id}`);
  revalidatePath("/app/creador/campanas");
  return { ok: true };
}

/* ---------- Vídeos ---------- */
export async function reviewVideoOrg(input: { video_id: string; status: "approved" | "changes_requested" | "rejected"; comment?: string }): Promise<Result & { info?: string }> {
  const s = await requireRole("artist");
  const p = z.object({ video_id: z.string().uuid(), status: z.enum(["approved", "changes_requested", "rejected"]), comment: z.string().trim().max(1000).optional() }).safeParse(input);
  if (!p.success) return fail("Datos no válidos.");
  const admin = createAdminClient();
  const { data: v } = await admin.from("campaign_videos").select("campaign_id").eq("id", p.data.video_id).maybeSingle();
  const { data: c } = v ? await admin.from("campaigns").select("org_id").eq("id", v.campaign_id).maybeSingle() : { data: null };
  if (!v || !c) return fail("Vídeo no encontrado.");
  try {
    await assertMember(s.userId, c.org_id);
  } catch (e) {
    return fail(e instanceof Error ? e.message : "Sin permiso");
  }
  const r = await reviewVideo(s.userId, "org", p.data.video_id, p.data.status, p.data.comment);
  if (!r.ok) return fail(r.error ?? "Error");
  revalidatePath("/app/artista", "layout");
  revalidatePath(`/app/admin/campanas/${v.campaign_id}`);
  revalidatePath("/app/creador", "layout");
  return { ok: true, info: r.info };
}

/** URL firmada de un archivo de la organización (factura) o de un vídeo de sus campañas. */
export async function orgFileUrl(path: string): Promise<{ ok: boolean; url?: string; error?: string }> {
  const s = await requireRole("artist");
  const admin = createAdminClient();
  let allowed = false;
  const m = path.match(/^orgs\/([0-9a-f-]{36})\//i);
  if (m) {
    try {
      await assertMember(s.userId, m[1]);
      allowed = true;
    } catch {
      allowed = false;
    }
  } else {
    const { data: v } = await admin.from("campaign_videos").select("campaign_id").eq("file_path", path).maybeSingle();
    const { data: c } = v ? await admin.from("campaigns").select("org_id").eq("id", v.campaign_id).maybeSingle() : { data: null };
    if (c) {
      try {
        await assertMember(s.userId, c.org_id);
        allowed = true;
      } catch {
        allowed = false;
      }
    }
  }
  if (!allowed) return { ok: false, error: "Sin permiso" };
  const { data } = await admin.storage.from("privado").createSignedUrl(path, 3600);
  return data?.signedUrl ? { ok: true, url: data.signedUrl } : { ok: false, error: "No se pudo abrir" };
}

/* ---------- Baja de creadores y avisos ---------- */
async function assertAppMember(userId: string, appId: string) {
  const admin = createAdminClient();
  const { data: app } = await admin.from("campaign_applications").select("campaign_id, creator_id").eq("id", appId).maybeSingle();
  const { data: c } = app ? await admin.from("campaigns").select("org_id").eq("id", app.campaign_id).maybeSingle() : { data: null };
  if (!app || !c) throw new Error("No encontrado.");
  await assertMember(userId, c.org_id);
  return app;
}

export async function removeCreatorOrg(input: { application_id: string; reason: string }): Promise<Result> {
  const s = await requireRole("artist");
  const p = z.object({ application_id: z.string().uuid(), reason: z.string().trim().min(3, "Escribe el motivo: lo verá el creador").max(500) }).safeParse(input);
  if (!p.success) return fail(p.error.issues[0]?.message ?? "Datos no válidos");
  let app;
  try {
    app = await assertAppMember(s.userId, p.data.application_id);
  } catch (e) {
    return fail(e instanceof Error ? e.message : "Sin permiso");
  }
  const { removeCreatorFromCampaign } = await import("@/lib/campaign-flow");
  const r = await removeCreatorFromCampaign(s.userId, "org", p.data.application_id, p.data.reason);
  if (!r.ok) return fail(r.error ?? "Error");
  revalidatePath("/app/artista", "layout");
  revalidatePath(`/app/admin/campanas/${app.campaign_id}`);
  revalidatePath("/app/creador", "layout");
  return { ok: true };
}

export async function warnCreatorOrg(input: { application_id: string; reason: string }): Promise<Result & { count?: number }> {
  const s = await requireRole("artist");
  const p = z.object({ application_id: z.string().uuid(), reason: z.string().trim().min(3, "Escribe el motivo: lo verá el creador").max(500) }).safeParse(input);
  if (!p.success) return fail(p.error.issues[0]?.message ?? "Datos no válidos");
  let app;
  try {
    app = await assertAppMember(s.userId, p.data.application_id);
  } catch (e) {
    return fail(e instanceof Error ? e.message : "Sin permiso");
  }
  const { issueStrike } = await import("@/lib/campaign-flow");
  const r = await issueStrike(s.userId, "org", { creator_id: app.creator_id, campaign_id: app.campaign_id, kind: "warning", reason: p.data.reason });
  if (!r.ok) return fail(r.error ?? "Error");
  revalidatePath("/app/artista", "layout");
  revalidatePath("/app/creador", "layout");
  return { ok: true, count: r.count };
}
