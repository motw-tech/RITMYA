"use server";
import { z } from "zod";
import { orgGuard } from "@/lib/orgs";
import { decidePublication, recheckPublication, type PublicationDecision } from "@/lib/publication-review";
import { orgVideoDecisionBlocked } from "@/lib/campaign-flow";

/** Acciones de la organización sobre la publicación de un vídeo aprobado (#291). */

/**
 * La organización verifica (o rechaza) a mano el enlace publicado. Con abono al publicar, darla por buena paga el
 * vídeo: el responsable o un miembro con el permiso de aprobar vídeos (S3-4).
 */
export async function decidePublicationOrg(input: PublicationDecision): Promise<{ ok: boolean; error?: string; info?: string }> {
  if (!z.string().uuid().safeParse(input?.video_id).success) return { ok: false, error: "Vídeo no encontrado." };
  const g = await orgGuard({ videoId: input.video_id }, "videos");
  if (!g.ok) return { ok: false, error: g.error };
  // «Gestionad las aprobaciones por mí»: las publicaciones también las revisa Ritmya.
  const ritmya = await orgVideoDecisionBlocked(input.video_id);
  if (ritmya) return { ok: false, error: ritmya };
  return decidePublication("org", g.s.userId, input);
}

/**
 * Vuelve a lanzar la comprobación automática de un enlace pendiente. Si pasa, con abono al publicar paga el vídeo:
 * pide el mismo permiso que verificarlo a mano (auditoría 25/11/2026; antes bastaba con ser miembro).
 */
export async function recheckPublicationOrg(videoId: string): Promise<{ ok: boolean; error?: string; info?: string }> {
  if (!z.string().uuid().safeParse(videoId).success) return { ok: false, error: "Vídeo no encontrado." };
  const g = await orgGuard({ videoId }, "videos");
  if (!g.ok) return { ok: false, error: g.error };
  const ritmya = await orgVideoDecisionBlocked(videoId);
  if (ritmya) return { ok: false, error: ritmya };
  return recheckPublication(videoId);
}
