"use server";
import { toJson } from "@/lib/db";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { permissionError } from "@/lib/admin-permissions";
import { createAdminClient } from "@/lib/supabase/admin";
import { isMediaUrl, OAUTH_PROVIDERS, type AuthContent } from "@/lib/auth-providers";

const ids = OAUTH_PROVIDERS.map((p) => p.id) as [string, ...string[]];
// Logos personalizados: solo archivos del bucket media de Supabase (nada de dominios de terceros).
const url = z.string().url().refine(isMediaUrl, { message: "El logo tiene que subirse desde aquí (bucket media)." }).optional().or(z.literal(""));
const schema = z.object({
  providers: z.array(z.enum(ids)).max(ids.length),
  icons: z.record(z.enum(ids), url),
  headline: z.string().trim().max(40),
  highlight: z.string().trim().max(40),
  cta_label: z.string().trim().min(1, "Falta el texto del botón").max(30),
  login_title: z.string().trim().min(1).max(40),
  login_subtitle: z.string().trim().max(80),
  signup_title: z.string().trim().min(1).max(40),
  signup_subtitle: z.string().trim().max(80),
  age_note: z.string().trim().max(120),
});

export async function saveAuth(input: unknown): Promise<{ ok: boolean; error?: string }> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "config.edit");
  if (denied) return { ok: false, error: denied };
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Revisa los campos" };
  const icons = Object.fromEntries(Object.entries(parsed.data.icons).filter(([, v]) => v)) as AuthContent["icons"];
  const value = { ...parsed.data, icons } as AuthContent;
  const admin = createAdminClient();
  const { error } = await admin.from("config").upsert({ key: "public.auth", value: toJson(value), updated_at: new Date().toISOString() });
  if (error) return { ok: false, error: error.message };
  await admin.from("activity_log").insert({ actor_id: s.userId, action: "config.update", object_type: "config", object_id: "public.auth", details: toJson(value) });
  revalidatePath("/", "layout");
  return { ok: true };
}
