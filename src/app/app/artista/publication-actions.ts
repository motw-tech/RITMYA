"use server";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { assertMember, orgGuard } from "@/lib/orgs";
import { createAdminClient } from "@/lib/supabase/admin";
import { decidePublication, recheckPublication, type PublicationDecision } from "@/lib/publication-review";
import { orgVideoDecisionBlocked } from "@/lib/campaign-flow";

/** Acciones de la organización sobre la publicación de un vídeo aprobado (#291). */

async function assertVideoMember(userId: string, videoId: string): Promise<string | null> {
  if (!z.string().uuid().safeParse(videoId).success) return "Vídeo no encontrado.";
  const admin = createAdminClient();
  const { data: v } = await admin.from("campaign_videos").select("campaign_id").eq("id", videoId).maybeSingle();
  const { data: c } = v ? await admin.from("campaigns").select("org_id").eq("id", v.campaign_id).maybeSingle() : { data: null };
  if (!c) return "Vídeo no encontrado.";
  try {
    await assertMember(userId, c.org_id);
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : "Sin permiso";
  }
}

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

/** Vuelve a lanzar la comprobación automática de un enlace pendiente. */
export async function recheckPublicationOrg(videoId: string): Promise<{ ok: boolean; error?: string; info?: string }> {
  const s = await requireRole("artist");
  const denied = await assertVideoMember(s.userId, videoId);
  if (denied) return { ok: false, error: denied };
  return recheckPublication(videoId);
}
