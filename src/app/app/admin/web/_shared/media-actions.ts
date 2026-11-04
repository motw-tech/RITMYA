"use server";
import type { Json } from "@/lib/database.types";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

const item = z.object({
  src: z.string().url().optional().or(z.literal("")),
  poster: z.string().url().optional().or(z.literal("")),
  handle: z.string().trim().min(1).max(60),
  caption: z.string().trim().max(200).optional(),
  sound: z.string().trim().max(120).optional(),
  likes: z.string().trim().max(20).optional(),
  comments: z.string().trim().max(20).optional(),
  shares: z.string().trim().max(20).optional(),
});

export type HeroVideo = z.infer<typeof item>;

export type VideoListKey = "public.hero_videos" | "public.auth_videos";
const LIST_META: Record<VideoListKey, string> = { "public.hero_videos": "Vídeos del móvil de la home", "public.auth_videos": "Vídeos de fondo de la pantalla de acceso" };

export async function saveHeroVideos(items: HeroVideo[], key: VideoListKey = "public.hero_videos"): Promise<{ ok: boolean; error?: string }> {
  const s = await requireRole("admin");
  const parsed = z.array(item).max(12).safeParse(items);
  if (!parsed.success) return { ok: false, error: "Revisa los campos: cada vídeo necesita un usuario y las URLs deben ser válidas." };
  const clean = parsed.data.map((v) => ({
    ...v,
    src: v.src || undefined,
    poster: v.poster || undefined,
    handle: v.handle.startsWith("@") ? v.handle : `@${v.handle}`,
  }));
  const admin = createAdminClient();
  const { error } = await admin.from("config").upsert({ key, value: clean as Json, description: LIST_META[key], updated_at: new Date().toISOString() });
  if (error) return { ok: false, error: error.message };
  await admin.from("activity_log").insert({ actor_id: s.userId, action: "config.update", object_type: "config", object_id: key, details: { count: clean.length } });
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Borra un archivo del bucket media (solo dentro de hero/, auth/, showcase/, steps/, brand/ o stories/). */
export async function deleteMediaFile(path: string): Promise<{ ok: boolean; error?: string }> {
  await requireRole("admin");
  if (!/^(hero|auth|showcase|steps|brand|stories)\//.test(path)) return { ok: false, error: "Ruta no permitida" };
  const admin = createAdminClient();
  const { error } = await admin.storage.from("media").remove([path]);
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}
