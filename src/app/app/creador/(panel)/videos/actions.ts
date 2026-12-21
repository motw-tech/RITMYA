"use server";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { creatorCannot } from "@/lib/creator/server";

/**
 * Envío de un vídeo con su enlace (sin borrador). Queda «en revisión» hasta que el artista lo da por bueno o pide que lo
 * rehagas (12/11/2026: sin aprobación automática); después se comprueba la publicación y se paga. Ver sendVideoLink.
 */
export async function submitVideoLink(input: { campaign_id: string; url: string }): Promise<{ ok: boolean; error?: string; info?: string }> {
  const s = await requireRole("creator");
  const p = z.object({ campaign_id: z.uuid(), url: z.string().trim().min(10).max(400) }).safeParse(input);
  if (!p.success) return { ok: false, error: "Pega el enlace completo del vídeo publicado." };
  const blocked = await creatorCannot(s.userId, "campaigns");
  if (blocked) return { ok: false, error: blocked };
  const { sendVideoLink } = await import("@/lib/video-link");
  const r = await sendVideoLink(s.userId, p.data.campaign_id, p.data.url, { kind: "creator", name: s.profile.full_name });
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, info: "Enlace enviado. Queda en revisión: cuando le den el visto bueno comprobamos la publicación y se te paga. Te avisamos por email." };
}
