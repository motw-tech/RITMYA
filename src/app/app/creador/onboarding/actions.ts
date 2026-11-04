"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { measureAndStoreAccount, scrapeErrorMessage, storeManualAccount } from "@/lib/metrics";
import { getPricingParams } from "@/lib/config";
import { creatorPriceBounds } from "@/lib/pricing";
import type { CreatorAccount, Platform } from "@/lib/database.types";
import { adminEmails, contactNotificationMail, creatorSubmittedMail, sendEmail } from "@/lib/email";
import { checked, dbErrorMessage } from "@/lib/db";

export interface ActionResult<T = undefined> {
  ok: boolean;
  error?: string;
  data?: T;
}

const platformSchema = z.enum(["tiktok", "instagram", "youtube"]);

export async function saveBasics(input: { display_name: string; country: string }): Promise<ActionResult> {
  const s = await requireRole("creator");
  const parsed = z.object({ display_name: z.string().trim().min(2).max(80), country: z.string().trim().length(2) }).safeParse(input);
  if (!parsed.success) return { ok: false, error: "Nombre (mínimo 2 letras) y país." };
  const supabase = await createClient();
  const { error } = await supabase.from("creators").update({ display_name: parsed.data.display_name, onboarding_step: 2 }).eq("user_id", s.userId);
  if (error) return { ok: false, error: error.message };
  checked("onboarding: perfil", await supabase.from("profiles").update({ full_name: parsed.data.display_name, country: parsed.data.country.toUpperCase() }).eq("id", s.userId));
  return { ok: true };
}

/** Precio sugerido del propio creador (lectura con su sesión: la RLS le deja leer su fila). */
async function mySuggested(): Promise<number | null> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const { data: c } = await supabase.from("creators").select("suggested_price_cents").eq("user_id", user.id).maybeSingle();
  return c?.suggested_price_cents ?? null;
}

export async function measureAccount(input: { platform: Platform; handle: string }): Promise<ActionResult<{ account: CreatorAccount; suggested: number | null }>> {
  const s = await requireRole("creator");
  const parsed = z.object({ platform: platformSchema, handle: z.string().trim().min(2).max(120) }).safeParse(input);
  if (!parsed.success) return { ok: false, error: "Indica la plataforma y tu usuario." };
  try {
    const { account } = await measureAndStoreAccount(s.userId, parsed.data.platform, parsed.data.handle);
    return { ok: true, data: { account, suggested: await mySuggested() } };
  } catch (e) {
    return { ok: false, error: scrapeErrorMessage(e) };
  }
}

export async function saveManualAccount(input: { platform: Platform; handle: string; followers: number | null; median_views: number | null }): Promise<ActionResult<{ account: CreatorAccount; suggested: number | null }>> {
  const s = await requireRole("creator");
  const parsed = z
    .object({
      platform: platformSchema,
      handle: z.string().trim().min(2).max(120),
      followers: z.number().int().min(0).max(500_000_000).nullable(),
      median_views: z.number().int().min(0).max(1_000_000_000).nullable(),
    })
    .safeParse(input);
  if (!parsed.success) return { ok: false, error: "Revisa el usuario y las cifras." };
  try {
    const account = await storeManualAccount(s.userId, parsed.data.platform, parsed.data.handle, parsed.data.followers, parsed.data.median_views);
    return { ok: true, data: { account, suggested: await mySuggested() } };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Error al guardar" };
  }
}

export async function removeAccount(accountId: string): Promise<ActionResult> {
  const s = await requireRole("creator");
  // Las cuentas solo las escribe el servidor (RLS): borrado con la service role, limitado a las del creador.
  const { error } = await createAdminClient().from("creator_accounts").delete().eq("id", accountId).eq("creator_id", s.userId);
  if (error) return { ok: false, error: dbErrorMessage(error) };
  const { recomputeCreatorPrice } = await import("@/lib/metrics");
  await recomputeCreatorPrice(s.userId);
  return { ok: true };
}

export async function finishAccountsStep(): Promise<ActionResult> {
  const s = await requireRole("creator");
  const supabase = await createClient();
  const { count } = await supabase.from("creator_accounts").select("id", { count: "exact", head: true }).eq("creator_id", s.userId);
  if (!count) return { ok: false, error: "Añade al menos una cuenta." };
  checked("onboarding: paso 3", await supabase.from("creators").update({ onboarding_step: 3 }).eq("user_id", s.userId));
  return { ok: true };
}

export async function saveNiche(input: { niches: string[]; content_language: string }): Promise<ActionResult> {
  const s = await requireRole("creator");
  const parsed = z
    .object({
      niches: z.array(z.string().max(30)).min(1, "Elige al menos un tipo de contenido").max(3, "Como máximo 3 tipos de contenido"),
      content_language: z.string().length(2),
    })
    .safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Revisa los campos" };
  const supabase = await createClient();
  const { error } = await supabase.from("creators").update({ ...parsed.data, onboarding_step: 4 }).eq("user_id", s.userId);
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

export async function savePrice(input: { price_eur: number; audience_country?: string }): Promise<ActionResult> {
  const s = await requireRole("creator");
  const parsed = z.object({ price_eur: z.number().int().min(10).max(10_000), audience_country: z.string().min(2).max(10).optional() }).safeParse(input);
  if (!parsed.success) return { ok: false, error: "Indica un precio en euros, sin decimales." };
  const supabase = await createClient();
  const params = await getPricingParams();
  if (parsed.data.audience_country) {
    if (!(parsed.data.audience_country in params.audience_factors)) return { ok: false, error: "Elige un país de la lista." };
    checked("savePrice: audiencia", await supabase.from("creators").update({ audience_country: parsed.data.audience_country }).eq("user_id", s.userId));
    const { recomputeCreatorPrice } = await import("@/lib/metrics");
    await recomputeCreatorPrice(s.userId); // el sugerido depende de la audiencia
  }
  const { data: c } = await supabase.from("creators").select("suggested_price_cents, review_status").eq("user_id", s.userId).single();
  const cents = parsed.data.price_eur * 100;
  if (c?.suggested_price_cents) {
    const { minCents, maxCents } = creatorPriceBounds(c.suggested_price_cents, params);
    if (cents < minCents || cents > maxCents) {
      return { ok: false, error: `Tu precio debe estar entre ${minCents / 100} € y ${maxCents / 100} € (del ${params.creator_min_pct} % al ${params.creator_max_pct} % del sugerido).` };
    }
  }
  if (c?.review_status === "suspended") return { ok: false, error: "Tu perfil está suspendido. Escríbenos desde Ayuda." };
  const nextStatus = c?.review_status === "approved" ? "approved" : "pending";
  // Precio y estado de revisión solo los escribe el servidor (RLS), después de validar contra el sugerido.
  const { error } = await createAdminClient().from("creators").update({ price_cents: cents, onboarding_step: 5, review_status: nextStatus }).eq("user_id", s.userId);
  if (error) return { ok: false, error: dbErrorMessage(error) };
  if (nextStatus === "pending" && c?.review_status !== "pending") {
    // Primera vez que envía el perfil (o lo reenvía tras cambios): confirmación al creador y aviso al equipo.
    const name = s.profile.full_name ?? "creador";
    await sendEmail(creatorSubmittedMail(s.email, name));
    const admins = adminEmails();
    if (admins.length) await sendEmail(contactNotificationMail(admins, { name, email: s.email, kind: "creador para aprobar", message: `${name} ha enviado su perfil (${parsed.data.price_eur} €/vídeo). Apruébalo en Admin → Bandeja.` }));
  }
  revalidatePath("/app/creador");
  revalidatePath("/app/admin");
  return { ok: true };
}
