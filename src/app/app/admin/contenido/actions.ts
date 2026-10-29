"use server";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

export interface ConfigState {
  ok?: boolean;
  error?: string;
}

const ALLOWED = new Set(["pricing", "commissions", "public.home_stats", "public.faq", "public.cases", "public.brands", "public.testimonials", "public.hero_videos", "public.hero", "public.showcase", "public.steps", "public.theme"]);

export async function saveConfig(_prev: ConfigState, formData: FormData): Promise<ConfigState> {
  const s = await requireRole("admin");
  const key = String(formData.get("key") || "");
  if (!ALLOWED.has(key)) return { error: "Clave no permitida" };
  let value: unknown;
  try {
    value = JSON.parse(String(formData.get("value") || ""));
  } catch {
    return { error: "JSON no válido" };
  }
  const admin = createAdminClient();
  const { error } = await admin.from("config").upsert({ key, value: value as never, updated_at: new Date().toISOString() });
  if (error) return { error: error.message };
  await admin.from("activity_log").insert({ actor_id: s.userId, action: "config.update", object_type: "config", object_id: key, details: value as never });
  revalidatePath("/", "layout");
  return { ok: true };
}
