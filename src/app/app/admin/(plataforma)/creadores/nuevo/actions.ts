"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { createUserAsAdmin, ensureProfile } from "@/lib/admin-users";
import { measureAndStoreAccount, recomputeCreatorPrice, scrapeErrorMessage, storeManualAccount } from "@/lib/metrics";
import { checked, reportError } from "@/lib/db";

export interface NewCreatorState {
  error?: string;
}

const schema = z.object({
  full_name: z.string().trim().min(2).max(80),
  email: z.string().trim().email(),
  country: z.string().trim().length(2).default("ES"),
  platform: z.enum(["tiktok", "instagram", "youtube"]),
  handle: z.string().trim().min(2).max(120),
  followers: z.string().optional(),
  median_views: z.string().optional(),
  measure: z.string().optional(),
  niches: z.string().optional(),
  content_language: z.string().length(2).default("es"),
  accepts_ugc: z.string().optional(),
  price_eur: z.string().optional(),
  status: z.enum(["pending", "approved"]).default("approved"),
  invite: z.string().optional(),
  internal_note: z.string().trim().max(2000).optional(),
});

const num = (v?: string) => (v && v.replace(/\D/g, "") ? Number(v.replace(/\D/g, "")) : null);

export async function createCreator(_prev: NewCreatorState, formData: FormData): Promise<NewCreatorState> {
  const s = await requireRole("admin");
  const parsed = schema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "Revisa los campos: nombre, email válido, plataforma y usuario." };
  const d = parsed.data;
  const admin = createAdminClient();

  let userId: string;
  try {
    // Un email que ya tiene cuenta no se toca: ni se cambia su rol ni se sobrescribe su ficha.
    const r = await createUserAsAdmin({ email: d.email, fullName: d.full_name, role: "creator", invite: d.invite === "on" });
    if (r.existed) return { error: r.role === "creator" ? "Ya existe un creador con ese email. Búscalo en la lista de creadores y edítalo desde su ficha." : "Ese email ya tiene una cuenta de artista o de administrador. Usa otro email." };
    userId = r.userId;
    const finalRole = await ensureProfile(userId, "creator", d.full_name, { created: true });
    if (finalRole !== "creator") return { error: "No se pudo crear la ficha de creador para ese email." };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudo crear el usuario" };
  }

  await admin.from("profiles").update({ country: d.country.toUpperCase() }).eq("id", userId);

  // Cuenta: medición automática si se pide y hay token; si no, cifras manuales.
  const wantMeasure = d.measure === "on" && !!process.env.APIFY_TOKEN;
  let measureError: string | null = null;
  if (wantMeasure) {
    try {
      await measureAndStoreAccount(userId, d.platform, d.handle);
    } catch (e) {
      measureError = scrapeErrorMessage(e);
    }
  }
  if (!wantMeasure || measureError) {
    try {
      await storeManualAccount(userId, d.platform, d.handle, num(d.followers), num(d.median_views));
    } catch (e) {
      return { error: e instanceof Error ? e.message : "No se pudo guardar la cuenta" };
    }
  }

  const niches = (d.niches || "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean).slice(0, 5);
  const price = num(d.price_eur);
  const { error: updateError } = await admin
    .from("creators")
    .update({
      display_name: d.full_name,
      niches,
      content_language: d.content_language,
      accepts_ugc: d.accepts_ugc === "on",
      price_cents: price ? price * 100 : null,
      review_status: d.status,
      onboarding_step: 5,
    })
    .eq("user_id", userId);
  if (updateError) reportError("alta manual de creador: ficha", updateError, { userId });
  // La nota interna va a creator_private (solo admin), no a la fila que lee el creador.
  const internalNote = [d.internal_note, measureError ? `Lectura automática falló: ${measureError}` : null].filter(Boolean).join("\n");
  if (internalNote) checked("alta manual de creador: nota interna", await admin.from("creator_private").upsert({ user_id: userId, internal_note: internalNote }, { onConflict: "user_id" }));
  await recomputeCreatorPrice(userId);
  if (!price) {
    const { data: c } = await admin.from("creators").select("suggested_price_cents").eq("user_id", userId).single();
    if (c?.suggested_price_cents) await admin.from("creators").update({ price_cents: c.suggested_price_cents }).eq("user_id", userId);
  }

  await admin.from("activity_log").insert({ actor_id: s.userId, action: "creator.create_manual", object_type: "creator", object_id: userId, details: { invite: d.invite === "on", platform: d.platform, handle: d.handle } });
  redirect(`/app/admin/creadores/${userId}`);
}
