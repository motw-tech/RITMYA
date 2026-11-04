"use server";
import type { Json } from "@/lib/database.types";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

export interface SaveResult {
  ok: boolean;
  error?: string;
}

const url = z.string().trim().url().or(z.literal(""));
const schema = z.object({
  community_label: z.string().trim().max(60),
  community_url: url,
  community_kicker: z.string().trim().max(30),
  extra_label: z.string().trim().max(60),
  extra_url: url,
  extra_kicker: z.string().trim().max(30),
  support_email: z.string().trim().email().or(z.literal("")),
  support_whatsapp: z.string().trim().max(30),
  payout_min_eur: z.coerce.number().min(0).max(10000),
  payout_days: z.string().trim().max(120),
  payout_note: z.string().trim().max(600),
  invoice_note: z.string().trim().max(600),
  stats_instructions: z.string().trim().max(800),
  ranking_prizes: z.array(z.string().trim().max(200)).max(3),
  help_rules: z.array(z.string().trim().min(1).max(300)).max(20),
  help_faq: z.array(z.object({ category: z.string().trim().min(1, "Cada pregunta necesita categoría").max(40), q: z.string().trim().min(1, "Pregunta vacía").max(200), a: z.string().trim().min(1, "Respuesta vacía").max(1500) })).max(60),
  help_guides: z.array(z.object({ section: z.string().trim().min(1).max(40), title: z.string().trim().min(1).max(120), text: z.string().trim().max(1500), href: url.optional() })).max(40),
});

export async function savePanel(input: unknown): Promise<SaveResult> {
  const s = await requireRole("admin");
  const p = schema.safeParse(input);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Revisa los campos" };
  const admin = createAdminClient();
  const { error } = await admin.from("config").upsert({ key: "app.panel", value: p.data as Json, description: "Panel de creador: comunidad, cobros, estadísticas y ayuda", updated_at: new Date().toISOString() });
  if (error) return { ok: false, error: error.message };
  await admin.from("activity_log").insert({ actor_id: s.userId, action: "config.update", object_type: "config", object_id: "app.panel", details: null });
  revalidatePath("/app/creador", "layout");
  return { ok: true };
}
