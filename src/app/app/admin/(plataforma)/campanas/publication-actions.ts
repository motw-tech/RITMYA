"use server";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { decidePublication, recheckPublication, recordManualViews, type PublicationDecision } from "@/lib/publication-review";

/** Acciones del admin sobre la publicación y las views de un vídeo aprobado (#291, #146). */

export async function decidePublicationAdmin(input: PublicationDecision): Promise<{ ok: boolean; error?: string; info?: string }> {
  const s = await requireRole("admin");
  return decidePublication("admin", s.userId, input);
}

export async function recheckPublicationAdmin(videoId: string): Promise<{ ok: boolean; error?: string; info?: string }> {
  await requireRole("admin");
  if (!z.string().uuid().safeParse(videoId).success) return { ok: false, error: "Vídeo no válido." };
  return recheckPublication(videoId);
}

export async function recordViewsAdmin(input: { video_id: string; views: number | null; removed?: boolean }): Promise<{ ok: boolean; error?: string; info?: string }> {
  const s = await requireRole("admin");
  return recordManualViews(s.userId, input);
}
