"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { measureAndStoreAccount, recomputeCreatorPrice, scrapeErrorMessage } from "@/lib/metrics";
import type { Creator, Json, ReviewStatus } from "@/lib/database.types";

export interface AdminState {
  ok?: boolean;
  error?: string;
}

async function log(actorId: string, action: string, objectId: string, details?: Record<string, unknown>) {
  const admin = createAdminClient();
  await admin.from("activity_log").insert({ actor_id: actorId, action, object_type: "creator", object_id: objectId, details: (details ?? null) as Json });
}

export async function setReviewStatus(_prev: AdminState, formData: FormData): Promise<AdminState> {
  const s = await requireRole("admin");
  const parsed = z
    .object({ id: z.string().uuid(), status: z.enum(["pending", "approved", "rejected", "suspended"]), note: z.string().trim().max(500).optional() })
    .safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "Datos no válidos" };
  const { id, status, note } = parsed.data;
  const admin = createAdminClient();
  const { error } = await admin.from("creators").update({ review_status: status as ReviewStatus, review_note: note || null }).eq("user_id", id);
  if (error) return { error: error.message };
  await log(s.userId, `creator.${status}`, id, { note });
  revalidatePath("/app/admin/creadores");
  revalidatePath(`/app/admin/creadores/${id}`);
  return { ok: true };
}

export async function updateCreatorAdmin(_prev: AdminState, formData: FormData): Promise<AdminState> {
  const s = await requireRole("admin");
  const parsed = z
    .object({
      id: z.string().uuid(),
      suggested_eur: z.coerce.number().int().min(0).max(100000).optional(),
      price_eur: z.coerce.number().int().min(0).max(100000).optional(),
      internal_rating: z.coerce.number().int().min(1).max(5).optional().or(z.literal("")),
      internal_note: z.string().trim().max(2000).optional(),
    })
    .safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "Datos no válidos" };
  const d = parsed.data;
  const admin = createAdminClient();
  const patch: Partial<Creator> = { internal_note: d.internal_note || null };
  if (d.suggested_eur) patch.suggested_price_cents = d.suggested_eur * 100;
  if (d.price_eur) patch.price_cents = d.price_eur * 100;
  if (d.internal_rating !== "" && d.internal_rating != null) patch.internal_rating = d.internal_rating;
  const { error } = await admin.from("creators").update(patch).eq("user_id", d.id);
  if (error) return { error: error.message };
  await log(s.userId, "creator.update", d.id, patch as Record<string, unknown>);
  revalidatePath(`/app/admin/creadores/${d.id}`);
  return { ok: true };
}

export async function refreshMetrics(_prev: AdminState, formData: FormData): Promise<AdminState> {
  const s = await requireRole("admin");
  const parsed = z.object({ id: z.string().uuid(), account_id: z.string().uuid() }).safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "Datos no válidos" };
  const admin = createAdminClient();
  const { data: acc } = await admin.from("creator_accounts").select("*").eq("id", parsed.data.account_id).single();
  if (!acc) return { error: "Cuenta no encontrada" };
  try {
    await measureAndStoreAccount(acc.creator_id, acc.platform, acc.handle);
    await log(s.userId, "creator.refresh_metrics", acc.creator_id, { platform: acc.platform, handle: acc.handle });
    revalidatePath(`/app/admin/creadores/${parsed.data.id}`);
    return { ok: true };
  } catch (e) {
    return { error: scrapeErrorMessage(e) };
  }
}

export async function markVerified(_prev: AdminState, formData: FormData): Promise<AdminState> {
  const s = await requireRole("admin");
  const parsed = z.object({ id: z.string().uuid(), account_id: z.string().uuid(), verified: z.enum(["1", "0"]) }).safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "Datos no válidos" };
  const admin = createAdminClient();
  const { error } = await admin.from("creator_accounts").update({ verified: parsed.data.verified === "1" }).eq("id", parsed.data.account_id);
  if (error) return { error: error.message };
  await recomputeCreatorPrice(parsed.data.id);
  await log(s.userId, "creator.account_verified", parsed.data.id, { account_id: parsed.data.account_id, verified: parsed.data.verified === "1" });
  revalidatePath(`/app/admin/creadores/${parsed.data.id}`);
  return { ok: true };
}

export async function setAccountStatus(_prev: AdminState, formData: FormData): Promise<AdminState> {
  const s = await requireRole("admin");
  const parsed = z.object({ id: z.string().uuid(), status: z.enum(["active", "suspended"]), reason: z.string().trim().max(300).optional() }).safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "Datos no válidos" };
  const admin = createAdminClient();
  const { error } = await admin.from("profiles").update({ status: parsed.data.status, suspended_reason: parsed.data.status === "suspended" ? parsed.data.reason || null : null }).eq("id", parsed.data.id);
  if (error) return { error: error.message };
  await log(s.userId, `account.${parsed.data.status}`, parsed.data.id, { reason: parsed.data.reason });
  revalidatePath(`/app/admin/creadores/${parsed.data.id}`);
  return { ok: true };
}
