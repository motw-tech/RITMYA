"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { logActivity, toJson } from "@/lib/db";

const flowSchema = z.object({
  pay_on: z.enum(["approval", "publication"]),
  publish_days: z.coerce.number().int().min(1).max(60),
  publish_grace_hours: z.coerce.number().int().min(0).max(240),
  bonus_day: z.coerce.number().int().min(7).max(120),
  auto_verify: z.boolean(),
});

/** Guarda la clave `campaigns` (flujo de vídeos y bonus). La leen también las funciones SQL. */
export async function saveCampaignFlow(input: unknown): Promise<{ ok: boolean; error?: string }> {
  const s = await requireRole("admin");
  const p = flowSchema.safeParse(input);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Revisa los campos" };
  const admin = createAdminClient();
  const { error } = await admin.from("config").upsert({ key: "campaigns", value: toJson(p.data), description: "Flujo de vídeos: momento del abono, plazo para publicar tras la aprobación y día del bonus", updated_at: new Date().toISOString() });
  if (error) return { ok: false, error: error.message };
  await logActivity(s.userId, "config.update", "config", "campaigns", p.data);
  revalidatePath("/app", "layout");
  return { ok: true };
}
