"use server";
import { toJson } from "@/lib/db";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import type { ThemeContent } from "@/lib/config";

const hex = z.string().trim().regex(/^#([0-9a-fA-F]{6})$/, "Usa colores en formato #rrggbb");
const url = z.string().url().optional().or(z.literal(""));

const schema = z.object({
  background: hex,
  surface: hex,
  foreground: hex,
  muted: hex,
  border: hex,
  brand: hex,
  brand_strong: hex,
  brand_soft: hex,
  accent: hex,
  logo_url: url,
  logo_height: z.coerce.number().int().min(16).max(80),
  favicon_url: url,
  site_name: z.string().trim().min(1, "Falta el nombre del sitio").max(60),
});

export async function saveTheme(input: unknown): Promise<{ ok: boolean; error?: string }> {
  const s = await requireRole("admin");
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Revisa los campos" };
  const value: ThemeContent = { ...parsed.data, logo_url: parsed.data.logo_url || undefined, favicon_url: parsed.data.favicon_url || undefined };
  const admin = createAdminClient();
  const { error } = await admin.from("config").upsert({ key: "public.theme", value: toJson(value), updated_at: new Date().toISOString() });
  if (error) return { ok: false, error: error.message };
  await admin.from("activity_log").insert({ actor_id: s.userId, action: "config.update", object_type: "config", object_id: "public.theme", details: toJson(value) });
  revalidatePath("/", "layout");
  return { ok: true };
}
