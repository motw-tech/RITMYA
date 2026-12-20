"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { creatorCannot, creatorDisplayName, notifyLater, removeUpload, toUserError, verifyUpload } from "@/lib/creator/server";
import { fail, ok, type ActionResult } from "@/lib/creator/result";
import { tellCollabOrg } from "@/lib/collab-server";

/**
 * Bloque 6b: el creador envía el guion (texto) o el borrador (vídeo sin publicar, subido a su carpeta privada) de una
 * colaboración directa. El orden y los plazos los comprueba submit_collab_step; aquí, el archivo y los permisos.
 */
export async function submitCollabStep(input: { campaign_id: string; kind: "script" | "draft"; body?: string; file_path?: string }): Promise<ActionResult> {
  const s = await requireRole("creator");
  const p = z
    .object({
      campaign_id: z.uuid(),
      kind: z.enum(["script", "draft"]),
      body: z.string().trim().max(5000, "El texto admite 5.000 caracteres.").optional(),
      file_path: z.string().max(300).optional(),
    })
    .safeParse(input);
  const path = input.kind === "draft" ? input.file_path || undefined : undefined;
  const failAndClean = async (error: string) => {
    if (path) await removeUpload("video", s.userId, path);
    return fail(error);
  };
  if (!p.success) return failAndClean(p.error.issues[0]?.message ?? "Revisa lo que envías.");
  const d = p.data;
  if (d.kind === "script" && (d.body ?? "").length < 20) return fail("Escribe el guion (al menos unas líneas).");
  if (d.kind === "draft" && !path) return fail("Sube el vídeo del borrador (sin publicar).");
  const blocked = await creatorCannot(s.userId, "campaigns");
  if (blocked) return failAndClean(blocked);
  if (path) {
    const bad = await verifyUpload("video", s.userId, path);
    if (bad) return fail(bad);
  }

  const admin = createAdminClient();
  const { error } = await admin.rpc("submit_collab_step", { p_creator: s.userId, p_campaign: d.campaign_id, p_kind: d.kind, p_body: d.body ?? "", p_file_path: path ?? "" });
  if (error) return failAndClean(toUserError(error, "submitCollabStep"));

  notifyLater("submitCollabStep", async () => {
    const { data: c } = await admin.from("campaigns").select("id, name, org_id").eq("id", d.campaign_id).maybeSingle();
    if (!c) return;
    const name = await creatorDisplayName(s.userId, s.profile.full_name);
    const what = d.kind === "script" ? "el guion" : "el borrador";
    await tellCollabOrg(c.org_id, `${name} ha enviado ${what} · ${c.name}`, `${name} ha enviado ${what} de «${c.name}». Revísalo: apruébalo para que siga al paso siguiente o pide cambios. Mientras lo revisas no corre su plazo.`, c.id);
  });
  revalidatePath(`/app/creador/campanas/${d.campaign_id}`);
  revalidatePath("/app/artista", "layout");
  return ok();
}
