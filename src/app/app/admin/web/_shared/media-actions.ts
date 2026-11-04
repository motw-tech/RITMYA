"use server";
import { z } from "zod";
import type { HeroVideoItem } from "@/lib/site-content";
import { saveSection, type SaveResult } from "./actions";

export type HeroVideo = HeroVideoItem;
export type VideoListKey = "public.hero_videos" | "public.auth_videos";

/**
 * Guarda y publica una lista de vídeos. Solo admite las dos claves de vídeos (comprobado en tiempo de ejecución).
 * (Los archivos ya no se borran sueltos: deleteMediaFile desapareció, #360; se borran al guardar si nadie los usa.)
 */
export async function saveHeroVideos(items: HeroVideo[], key: VideoListKey = "public.hero_videos", version?: string): Promise<SaveResult> {
  const k = z.enum(["public.hero_videos", "public.auth_videos"]).safeParse(key);
  if (!k.success) return { ok: false, error: "Lista de vídeos no permitida" };
  return saveSection(k.data, items, "publish", { version });
}
