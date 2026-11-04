"use server";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { permissionError } from "@/lib/admin-permissions";
import { createAdminClient } from "@/lib/supabase/admin";
import { isMediaPath, type HeroVideoItem } from "@/lib/site-content";
import { saveSection, type SaveResult } from "./actions";

export type HeroVideo = HeroVideoItem;
export type VideoListKey = "public.hero_videos" | "public.auth_videos";

/** Guarda y publica una lista de vídeos. Solo admite las dos claves de vídeos (comprobado en tiempo de ejecución). */
export async function saveHeroVideos(items: HeroVideo[], key: VideoListKey = "public.hero_videos"): Promise<SaveResult> {
  const k = z.enum(["public.hero_videos", "public.auth_videos"]).safeParse(key);
  if (!k.success) return { ok: false, error: "Lista de vídeos no permitida" };
  return saveSection(k.data, items, "publish");
}

/**
 * Borra un archivo del bucket media (solo hero/, auth/, showcase/, steps/, brand/ o stories/, sin "..").
 * El editor de la web ya no lo usa (los archivos se borran al guardar, cuando dejan de estar referenciados);
 * se mantiene para Admin → Registro y acceso.
 */
export async function deleteMediaFile(path: string): Promise<{ ok: boolean; error?: string }> {
  const denied = permissionError((await requireRole("admin")).profile, "config.edit");
  if (denied) return { ok: false, error: denied };
  if (typeof path !== "string" || !isMediaPath(path)) return { ok: false, error: "Ruta no permitida" };
  const { error } = await createAdminClient().storage.from("media").remove([path]);
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}
