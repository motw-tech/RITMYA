"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { measureAndStoreAccount, recomputeCreatorPrice, scrapeErrorMessage } from "@/lib/metrics";
import type { Creator, Json, ReviewStatus } from "@/lib/database.types";
import { adminEmails, creatorApprovedMail, creatorChangesMail, creatorRejectedMail, creatorSuspendedMail, sendEmail } from "@/lib/email";
import { authErrorEs } from "@/lib/auth-errors";

export interface AdminState {
  ok?: boolean;
  error?: string;
  info?: string;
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

  // Correo al creador (si hay RESEND_API_KEY). "Pendiente" no avisa.
  let mailInfo: string | undefined;
  if (status !== "pending") {
    const [{ data: userRes }, { data: profile }] = await Promise.all([admin.auth.admin.getUserById(id), admin.from("profiles").select("full_name").eq("id", id).maybeSingle()]);
    const email = userRes?.user?.email;
    const name = profile?.full_name || "creador";
    if (email) {
      const mail = status === "approved" ? creatorApprovedMail(email, name) : status === "rejected" ? (note ? creatorChangesMail(email, name, note) : creatorRejectedMail(email, name)) : creatorSuspendedMail(email, name, note ?? "");
      const r = await sendEmail(mail);
      mailInfo = r.ok ? `Correo enviado a ${email}.` : r.skipped ? "Correo no enviado: falta RESEND_API_KEY." : `Correo no enviado (${r.error}).`;
      await log(s.userId, "creator.email", id, { status, sent: r.ok, skipped: r.skipped ?? false });
    }
  }
  revalidatePath("/app/admin/creadores");
  revalidatePath(`/app/admin/creadores/${id}`);
  revalidatePath("/app/admin");
  return { ok: true, info: mailInfo };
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

/** Edición completa de la ficha por el admin. */
export async function updateCreatorProfile(_prev: AdminState, formData: FormData): Promise<AdminState> {
  const s = await requireRole("admin");
  const parsed = z
    .object({
      id: z.string().uuid(),
      display_name: z.string().trim().min(1, "Falta el nombre").max(80),
      email: z.string().trim().email("Email no válido"),
      country: z.string().trim().length(2),
      content_language: z.string().trim().length(2),
      audience_country: z.string().trim().min(2).max(10),
      niches: z.string().optional(),
      suggested_eur: z.coerce.number().int().min(0).max(100000).optional().or(z.literal("")),
      price_eur: z.coerce.number().int().min(0).max(100000).optional().or(z.literal("")),
      internal_rating: z.coerce.number().int().min(1).max(5).optional().or(z.literal("")),
      internal_note: z.string().trim().max(2000).optional(),
    })
    .safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Datos no válidos" };
  const d = parsed.data;
  const admin = createAdminClient();

  // Email (auth) y nombre (profile)
  const { data: u } = await admin.auth.admin.getUserById(d.id);
  if (u?.user && u.user.email?.toLowerCase() !== d.email.toLowerCase()) {
    // Un email de ADMIN_EMAILS confirmado convierte la cuenta en admin: no se asigna a un creador desde aquí.
    if (adminEmails().map((e) => e.toLowerCase()).includes(d.email.trim().toLowerCase())) return { error: "Ese email está reservado para administradores." };
    const { error } = await admin.auth.admin.updateUserById(d.id, { email: d.email, email_confirm: true });
    if (error) return { error: `No se pudo cambiar el email: ${authErrorEs(error)}` };
  }
  await admin.from("profiles").update({ full_name: d.display_name, country: d.country }).eq("id", d.id);

  const patch: Partial<Creator> = {
    display_name: d.display_name,
    content_language: d.content_language,
    audience_country: d.audience_country,
    niches: (d.niches ?? "").split(",").map((x) => x.trim()).filter(Boolean),
    internal_note: d.internal_note || null,
    internal_rating: d.internal_rating === "" || d.internal_rating == null ? null : d.internal_rating,
    price_cents: d.price_eur === "" || d.price_eur == null ? null : d.price_eur * 100,
  };
  const { error } = await admin.from("creators").update(patch).eq("user_id", d.id);
  if (error) return { error: error.message };
  // Recalcular sugerido con la audiencia; si el admin fijó uno a mano, respetarlo.
  await recomputeCreatorPrice(d.id);
  if (d.suggested_eur !== "" && d.suggested_eur != null && d.suggested_eur > 0) await admin.from("creators").update({ suggested_price_cents: d.suggested_eur * 100 }).eq("user_id", d.id);
  await log(s.userId, "creator.update", d.id, patch as Record<string, unknown>);
  revalidatePath("/app/admin/creadores");
  revalidatePath(`/app/admin/creadores/${d.id}`);
  return { ok: true };
}

/** Edita las cifras de una cuenta social (y su verificación). */
export async function updateAccountAdmin(_prev: AdminState, formData: FormData): Promise<AdminState> {
  const s = await requireRole("admin");
  const parsed = z
    .object({
      id: z.string().uuid(),
      account_id: z.string().uuid(),
      handle: z.string().trim().min(1).max(120),
      followers: z.coerce.number().int().min(0).max(500_000_000).optional().or(z.literal("")),
      median_views: z.coerce.number().int().min(0).max(1_000_000_000).optional().or(z.literal("")),
      verified: z.enum(["1", "0"]).default("0"),
    })
    .safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "Datos no válidos" };
  const d = parsed.data;
  const admin = createAdminClient();
  const { error } = await admin
    .from("creator_accounts")
    .update({ handle: d.handle.replace(/^@/, ""), followers: d.followers === "" || d.followers == null ? null : d.followers, median_views_30d: d.median_views === "" || d.median_views == null ? null : d.median_views, verified: d.verified === "1", measured_at: new Date().toISOString() })
    .eq("id", d.account_id);
  if (error) return { error: error.message };
  await recomputeCreatorPrice(d.id);
  await log(s.userId, "creator.account_update", d.id, { account_id: d.account_id });
  revalidatePath(`/app/admin/creadores/${d.id}`);
  return { ok: true };
}

export async function deleteAccountAdmin(_prev: AdminState, formData: FormData): Promise<AdminState> {
  const s = await requireRole("admin");
  const parsed = z.object({ id: z.string().uuid(), account_id: z.string().uuid() }).safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "Datos no válidos" };
  const admin = createAdminClient();
  const { error } = await admin.from("creator_accounts").delete().eq("id", parsed.data.account_id);
  if (error) return { error: error.message };
  await recomputeCreatorPrice(parsed.data.id);
  await log(s.userId, "creator.account_delete", parsed.data.id, { account_id: parsed.data.account_id });
  revalidatePath(`/app/admin/creadores/${parsed.data.id}`);
  return { ok: true };
}

/** Borra la cuenta entera (auth + perfil + ficha + cuentas, en cascada). */
export async function deleteCreator(id: string): Promise<{ ok: boolean; error?: string }> {
  const s = await requireRole("admin");
  if (id === s.userId) return { ok: false, error: "No puedes borrar tu propia cuenta." };
  const admin = createAdminClient();
  const { data: p } = await admin.from("profiles").select("role").eq("id", id).maybeSingle();
  if (p?.role === "admin") return { ok: false, error: "No se puede borrar a un administrador desde aquí." };
  const { error } = await admin.auth.admin.deleteUser(id);
  if (error) return { ok: false, error: error.message };
  await admin.from("activity_log").insert({ actor_id: s.userId, action: "creator.delete", object_type: "creator", object_id: id, details: null });
  revalidatePath("/app/admin/creadores");
  revalidatePath("/app/admin");
  return { ok: true };
}
