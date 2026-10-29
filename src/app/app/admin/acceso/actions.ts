"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { OAUTH_PROVIDERS, type AuthContent } from "@/lib/config";

const ids = OAUTH_PROVIDERS.map((p) => p.id) as [string, ...string[]];
const schema = z.object({ providers: z.array(z.enum(ids)).max(ids.length) });

export async function saveAuth(input: unknown): Promise<{ ok: boolean; error?: string }> {
  const s = await requireRole("admin");
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Revisa los proveedores" };
  const value = parsed.data as AuthContent;
  const admin = createAdminClient();
  const { error } = await admin.from("config").upsert({ key: "public.auth", value: value as never, updated_at: new Date().toISOString() });
  if (error) return { ok: false, error: error.message };
  await admin.from("activity_log").insert({ actor_id: s.userId, action: "config.update", object_type: "config", object_id: "public.auth", details: value as never });
  revalidatePath("/", "layout");
  return { ok: true };
}
