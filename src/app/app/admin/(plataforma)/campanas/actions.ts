"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendEmail, simpleMail } from "@/lib/email";
import { campaignBudget, decideApplication, issueStrike, orgBalance, removeCreatorFromCampaign, reviewVideo } from "@/lib/campaign-flow";
import { formatMoney } from "@/lib/pricing";
import { siteUrl } from "@/lib/env";
import { dbErrorMessage, logActivity } from "@/lib/db";
import type { CampaignStatus } from "@/lib/database.types";

export interface CampaignState {
  ok?: boolean;
  error?: string;
  info?: string;
}

const log = (actorId: string, action: string, objectId: string, details?: Record<string, unknown>) => logActivity(actorId, action, "campaign", objectId, details);

const money = z.preprocess((v) => (v === "" || v == null ? undefined : v), z.coerce.number().min(0).max(1_000_000).optional());
const int = z.preprocess((v) => (v === "" || v == null ? undefined : v), z.coerce.number().int().min(0).max(10_000).optional());
const date = z.preprocess((v) => (v === "" || v == null ? undefined : v), z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional());
const url = z.string().trim().url().max(400).or(z.literal("")).optional();

const schema = z.object({
  org_id: z.string().uuid(),
  name: z.string().trim().min(2, "La campaña necesita un nombre").max(120),
  artist_name: z.string().trim().max(120).optional(),
  song_title: z.string().trim().max(160).optional(),
  sound_url: url,
  cover_url: url,
  cover_video_url: url,
  material_url: url,
  // Hashtags obligatorios de la publicación (#291): «#uno #dos» → ["uno", "dos"].
  hashtags: z.preprocess(
    (v) => (typeof v === "string" ? [...new Set(v.split(/[\s,]+/).map((t) => t.replace(/^#+/, "").trim()).filter(Boolean))] : []),
    z.array(z.string().regex(/^[\p{L}\p{N}_]{1,60}$/u, "Hashtag no válido: solo letras, números y _")).max(10, "Como mucho 10 hashtags"),
  ),
  brief: z.string().trim().max(5000).optional(),
  rules: z.string().trim().max(3000).optional(),
  delivery_days: z.coerce.number().int().min(1).max(90).default(7),
  max_videos_per_creator: int,
  budget_eur: money,
  platform_pct: z.coerce.number().min(0).max(90).default(0),
  creator_pct: z.coerce.number().min(0).max(90).default(0),
  suggested_min_eur: money,
  suggested_max_eur: money,
  max_creators: int,
  start_date: date,
  end_date: date,
  status: z.enum(["draft", "pending_review", "pending_approval", "approved", "active", "paused", "finished", "cancelled"]).default("pending_approval"),
})
  .refine((d) => !d.start_date || !d.end_date || d.start_date <= d.end_date, { message: "La fecha de fin no puede ser anterior a la de inicio.", path: ["end_date"] })
  .refine((d) => d.suggested_min_eur == null || d.suggested_max_eur == null || d.suggested_min_eur <= d.suggested_max_eur, { message: "La orientación mínima no puede ser mayor que la máxima.", path: ["suggested_max_eur"] });

const clean = (d: z.infer<typeof schema>) => ({
  org_id: d.org_id,
  name: d.name,
  artist_name: d.artist_name || null,
  song_title: d.song_title || null,
  sound_url: d.sound_url || null,
  cover_url: d.cover_url || null,
  cover_video_url: d.cover_video_url || null,
  material_url: d.material_url || null,
  hashtags: d.hashtags,
  brief: d.brief || null,
  rules: d.rules || null,
  delivery_days: d.delivery_days,
  max_videos_per_creator: d.max_videos_per_creator ?? null,
  budget_cents: d.budget_eur != null ? Math.round(d.budget_eur * 100) : null,
  platform_pct: d.platform_pct,
  creator_pct: d.creator_pct,
  suggested_min_cents: d.suggested_min_eur != null ? Math.round(d.suggested_min_eur * 100) : null,
  suggested_max_cents: d.suggested_max_eur != null ? Math.round(d.suggested_max_eur * 100) : null,
  max_creators: d.max_creators ?? null,
  start_date: d.start_date ?? null,
  end_date: d.end_date ?? null,
  status: d.status,
});

async function notifyOrg(orgId: string, subject: string, text: string, campaignId: string) {
  const admin = createAdminClient();
  const { data: members } = await admin.from("organization_members").select("email, full_name").eq("org_id", orgId).eq("status", "active");
  let sent = 0;
  for (const m of members ?? []) {
    const r = await sendEmail(simpleMail(m.email, subject, `Hola ${m.full_name ?? ""}, ${text}`, { label: "Ver la campaña", href: `${siteUrl()}/app/artista/campanas/${campaignId}` }));
    if (r.ok) sent++;
  }
  return sent;
}

export async function createCampaign(_prev: CampaignState, formData: FormData): Promise<CampaignState> {
  const s = await requireRole("admin");
  const p = schema.safeParse(Object.fromEntries(formData));
  if (!p.success) return { error: p.error.issues[0]?.message ?? "Revisa los campos" };
  const admin = createAdminClient();
  const { data, error } = await admin.from("campaigns").insert({ ...clean(p.data), created_by: s.userId }).select("id").single();
  if (error || !data) return { error: dbErrorMessage(error, "No se pudo crear") };
  await log(s.userId, "campaign.create", data.id, { org_id: p.data.org_id, status: p.data.status, budget_cents: clean(p.data).budget_cents });
  if (p.data.status === "pending_approval") await notifyOrg(p.data.org_id, `Nueva campaña para aprobar: ${p.data.name}`, `hemos preparado la campaña «${p.data.name}». Entra en tu panel, revisa el brief y apruébala para que los creadores empiecen.`, data.id);
  redirect(`/app/admin/campanas/${data.id}`);
}

export async function updateCampaign(_prev: CampaignState, formData: FormData): Promise<CampaignState> {
  const s = await requireRole("admin");
  const raw = Object.fromEntries(formData);
  const id = z.string().uuid().safeParse(raw.id);
  const p = schema.safeParse(raw);
  if (!id.success || !p.success) return { error: p.success ? "Id no válido" : p.error.issues[0]?.message ?? "Revisa los campos" };
  const admin = createAdminClient();
  const { data: before } = await admin.from("campaigns").select("*").eq("id", id.data).maybeSingle();
  if (!before) return { error: "Campaña no encontrada." };
  const next = clean(p.data);
  // Con creadores aceptados o cargos, la campaña no cambia de organización (los cargos quedarían repartidos) (#163).
  if (next.org_id !== before.org_id) {
    const [{ count: acceptedApps }, { count: charges }] = await Promise.all([
      admin.from("campaign_applications").select("id", { count: "exact", head: true }).eq("campaign_id", id.data).eq("status", "accepted"),
      admin.from("org_transactions").select("id", { count: "exact", head: true }).eq("campaign_id", id.data),
    ]);
    if ((acceptedApps ?? 0) + (charges ?? 0) > 0) return { error: "Esta campaña ya tiene creadores aceptados o cargos: no puede cambiar de organización. Crea una campaña nueva para la otra organización." };
  }
  // La bolsa no puede quedar por debajo de lo ya gastado.
  const budget = await campaignBudget(id.data);
  if (next.budget_cents != null && next.budget_cents < budget.spent_cents) return { error: `La bolsa no puede ser menor que lo ya gastado (${formatMoney(budget.spent_cents)}).` };
  const { error } = await admin.from("campaigns").update(next).eq("id", id.data);
  if (error) return { error: dbErrorMessage(error) };
  // Registro con lo que ha cambiado (antes → después).
  const changes: Record<string, { from: unknown; to: unknown }> = {};
  for (const [k, v] of Object.entries(next)) {
    const prev = (before as Record<string, unknown>)[k];
    if (String(prev ?? "") !== String(v ?? "")) changes[k] = { from: prev, to: v };
  }
  await log(s.userId, "campaign.update", id.data, { changes });
  let info: string | undefined;
  if (next.budget_cents != null && next.budget_cents !== before.budget_cents) {
    const balance = await orgBalance(next.org_id);
    if (next.budget_cents - budget.spent_cents > balance) info = `Ojo: lo que queda de bolsa (${formatMoney(next.budget_cents - budget.spent_cents)}) supera el saldo de la organización (${formatMoney(balance)}).`;
  }
  if (before && before.status !== p.data.status && p.data.status === "pending_approval") {
    const n = await notifyOrg(p.data.org_id, `Campaña para aprobar: ${p.data.name}`, `la campaña «${p.data.name}» está lista para tu revisión. Entra en tu panel, mira el brief y apruébala.`, id.data);
    if (n) info = [info, `Aviso enviado a ${n} persona(s) del equipo.`].filter(Boolean).join(" ");
  }
  revalidatePath(`/app/admin/campanas/${id.data}`);
  revalidatePath("/app/admin/campanas");
  revalidatePath("/app/artista", "layout");
  revalidatePath("/app/creador/campanas");
  return { ok: true, info };
}

export async function setCampaignStatus(_prev: CampaignState, formData: FormData): Promise<CampaignState> {
  const s = await requireRole("admin");
  const p = z.object({ id: z.string().uuid(), status: z.enum(["draft", "pending_review", "pending_approval", "approved", "active", "paused", "finished", "cancelled"]) }).safeParse(Object.fromEntries(formData));
  if (!p.success) return { error: "Datos no válidos" };
  const admin = createAdminClient();
  const { error } = await admin.from("campaigns").update({ status: p.data.status as CampaignStatus }).eq("id", p.data.id);
  if (error) return { error: dbErrorMessage(error) };
  await log(s.userId, `campaign.${p.data.status}`, p.data.id);
  revalidatePath(`/app/admin/campanas/${p.data.id}`);
  revalidatePath("/app/admin/campanas");
  revalidatePath("/app/artista", "layout");
  revalidatePath("/app/creador/campanas");
  return { ok: true };
}

/** Solo se borran campañas sin propuestas, vídeos ni movimientos (borradores); el resto se cancela (#19). */
export async function deleteCampaign(id: string): Promise<CampaignState> {
  const s = await requireRole("admin");
  const admin = createAdminClient();
  const [{ count: apps }, { count: videos }, { count: txs }] = await Promise.all([
    admin.from("campaign_applications").select("id", { count: "exact", head: true }).eq("campaign_id", id),
    admin.from("campaign_videos").select("id", { count: "exact", head: true }).eq("campaign_id", id),
    admin.from("org_transactions").select("id", { count: "exact", head: true }).eq("campaign_id", id),
  ]);
  if ((apps ?? 0) + (videos ?? 0) + (txs ?? 0) > 0) return { error: "No se puede borrar: tiene propuestas, vídeos o cargos que hay que conservar. Cancélala en su lugar." };
  const { error } = await admin.from("campaigns").delete().eq("id", id);
  if (error) return { error: dbErrorMessage(error) };
  await log(s.userId, "campaign.delete", id);
  redirect("/app/admin/campanas");
}

export async function decideApplicationAdmin(_prev: CampaignState, formData: FormData): Promise<CampaignState> {
  const s = await requireRole("admin");
  const p = z.object({ id: z.string().uuid(), campaign_id: z.string().uuid(), action: z.enum(["accept", "counter", "reject"]), counter_eur: z.preprocess((v) => (v === "" || v == null ? undefined : v), z.coerce.number().min(1).max(100000).optional()), note: z.string().trim().max(500).optional() }).safeParse(Object.fromEntries(formData));
  if (!p.success) return { error: "Datos no válidos" };
  const d = p.data;
  const r = await decideApplication(s.userId, "admin", d.id, d.action === "counter" ? { action: "counter", counter_cents: Math.round((d.counter_eur ?? 0) * 100), note: d.note } : d.action === "reject" ? { action: "reject", note: d.note } : { action: "accept" });
  if (!r.ok) return { error: r.error };
  revalidatePath(`/app/admin/campanas/${d.campaign_id}`);
  revalidatePath("/app/artista", "layout");
  revalidatePath("/app/creador/campanas");
  return { ok: true };
}

export async function reviewVideoAdmin(_prev: CampaignState, formData: FormData): Promise<CampaignState> {
  const s = await requireRole("admin");
  const p = z.object({ id: z.string().uuid(), campaign_id: z.string().uuid(), status: z.enum(["approved", "changes_requested", "rejected"]), comment: z.string().trim().max(1000).optional() }).safeParse(Object.fromEntries(formData));
  if (!p.success) return { error: "Datos no válidos" };
  const r = await reviewVideo(s.userId, "admin", p.data.id, p.data.status, p.data.comment);
  if (!r.ok) return { error: r.error };
  revalidatePath(`/app/admin/campanas/${p.data.campaign_id}`);
  revalidatePath("/app/artista", "layout");
  revalidatePath("/app/creador", "layout");
  return { ok: true, info: r.info };
}

export async function duplicateCampaign(id: string): Promise<CampaignState> {
  const s = await requireRole("admin");
  const admin = createAdminClient();
  const { data: c } = await admin.from("campaigns").select("*").eq("id", id).maybeSingle();
  if (!c) return { error: "No encontrada" };
  const { id: _id, created_at: _ca, updated_at: _ua, org_note: _n, org_decided_at: _da, org_decided_by: _db, ...rest } = c;
  void _id; void _ca; void _ua; void _n; void _da; void _db;
  const { data, error } = await admin.from("campaigns").insert({ ...rest, name: `${c.name} (copia)`, status: "draft", created_by: s.userId }).select("id").single();
  if (error || !data) return { error: error?.message ?? "No se pudo duplicar" };
  await log(s.userId, "campaign.duplicate", data.id, { from: id });
  redirect(`/app/admin/campanas/${data.id}`);
}

export async function removeCreatorAdmin(_prev: CampaignState, formData: FormData): Promise<CampaignState> {
  const s = await requireRole("admin");
  const p = z.object({ id: z.string().uuid(), campaign_id: z.string().uuid(), reason: z.string().trim().min(3, "Escribe el motivo: lo verá el creador").max(500) }).safeParse(Object.fromEntries(formData));
  if (!p.success) return { error: p.error.issues[0]?.message ?? "Datos no válidos" };
  const r = await removeCreatorFromCampaign(s.userId, "admin", p.data.id, p.data.reason);
  if (!r.ok) return { error: r.error };
  revalidatePath(`/app/admin/campanas/${p.data.campaign_id}`);
  revalidatePath("/app/artista", "layout");
  revalidatePath("/app/creador", "layout");
  return { ok: true };
}

export async function strikeAdmin(_prev: CampaignState, formData: FormData): Promise<CampaignState> {
  const s = await requireRole("admin");
  const p = z.object({ creator_id: z.string().uuid(), campaign_id: z.string().uuid().optional().or(z.literal("")), kind: z.enum(["warning", "penalty"]), reason: z.string().trim().min(3, "Escribe el motivo").max(500), amount_eur: z.preprocess((v) => (v === "" || v == null ? undefined : v), z.coerce.number().min(0).max(100000).optional()) }).safeParse(Object.fromEntries(formData));
  if (!p.success) return { error: p.error.issues[0]?.message ?? "Datos no válidos" };
  const r = await issueStrike(s.userId, "admin", { creator_id: p.data.creator_id, campaign_id: p.data.campaign_id || null, kind: p.data.kind, reason: p.data.reason, amount_cents: p.data.amount_eur != null ? Math.round(p.data.amount_eur * 100) : undefined });
  if (!r.ok) return { error: r.error };
  if (p.data.campaign_id) revalidatePath(`/app/admin/campanas/${p.data.campaign_id}`);
  revalidatePath(`/app/admin/creadores/${p.data.creator_id}`);
  revalidatePath("/app/creador", "layout");
  return { ok: true, info: `Lleva ${r.count} aviso(s)/penalización(es).` };
}
