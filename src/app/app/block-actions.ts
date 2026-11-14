"use server";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { orgGuard } from "@/lib/orgs";
import { audit } from "@/lib/audit";
import { reportError } from "@/lib/db";
import { permissionError } from "@/lib/admin-permissions";

type Res = { ok: boolean; error?: string; info?: string };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Bloqueos (App Store 1.2, decisión del 07/11/2026): una organización bloquea a un creador (no puede apuntarse a sus
 * campañas: lo impide applications_respect_blocks en SQL) y un creador bloquea a una organización (deja de ver sus
 * campañas). El admin ve todos los bloqueos y los quita.
 */
export async function blockCreatorByOrg(applicationId: string): Promise<Res> {
  if (!UUID.test(applicationId)) return { ok: false, error: "Datos no válidos." };
  const g = await orgGuard({ applicationId }, "campaigns");
  if (!g.ok) return { ok: false, error: g.error };
  const admin = createAdminClient();
  const { data: app } = await admin.from("campaign_applications").select("creator_id").eq("id", applicationId).maybeSingle();
  if (!app) return { ok: false, error: "Propuesta no encontrada." };
  const { error } = await admin.from("user_blocks").upsert({ org_id: g.orgId, creator_id: app.creator_id, blocked_by: "org", actor_id: g.s.userId }, { onConflict: "org_id,creator_id,blocked_by", ignoreDuplicates: true });
  if (error) {
    reportError("bloquear creador", error, { applicationId });
    return { ok: false, error: "No se ha podido bloquear. Inténtalo de nuevo." };
  }
  await audit(g.s.userId, "block.org_creator", "creator", app.creator_id, { org_id: g.orgId });
  revalidatePath("/app/artista", "layout");
  return { ok: true, info: "Creador bloqueado: ya no podrá apuntarse a vuestras campañas. Sus propuestas abiertas puedes rechazarlas aquí." };
}

export async function blockOrgByCreator(campaignId: string): Promise<Res> {
  if (!UUID.test(campaignId)) return { ok: false, error: "Datos no válidos." };
  const s = await requireRole("creator");
  if (s.viewingAs) return { ok: false, error: "Estás en modo vista (solo lectura)." };
  const admin = createAdminClient();
  const { data: c } = await admin.from("campaigns").select("org_id").eq("id", campaignId).maybeSingle();
  if (!c) return { ok: false, error: "Campaña no encontrada." };
  const { error } = await admin.from("user_blocks").upsert({ org_id: c.org_id, creator_id: s.userId, blocked_by: "creator", actor_id: s.userId }, { onConflict: "org_id,creator_id,blocked_by", ignoreDuplicates: true });
  if (error) {
    reportError("bloquear organización", error, { campaignId });
    return { ok: false, error: "No se ha podido bloquear. Inténtalo de nuevo." };
  }
  await audit(s.userId, "block.creator_org", "organization", c.org_id);
  revalidatePath("/app/creador", "layout");
  return { ok: true, info: "Organización bloqueada: dejarás de ver sus campañas. Si cambias de idea, escríbenos." };
}

/** Admin: quita un bloqueo. */
export async function unblockAdmin(blockId: string): Promise<Res> {
  // requireRole y no getSession: exige el segundo factor del admin (MFA), como el resto de acciones del admin.
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "platform.manage");
  if (denied) return { ok: false, error: denied };
  if (!UUID.test(blockId)) return { ok: false, error: "Datos no válidos." };
  const admin = createAdminClient();
  const { data, error } = await admin.from("user_blocks").delete().eq("id", blockId).select("org_id, creator_id, blocked_by").maybeSingle();
  if (error) return { ok: false, error: "No se ha podido quitar el bloqueo." };
  await audit(s.userId, "block.removed", "creator", data?.creator_id ?? blockId, { org_id: data?.org_id, blocked_by: data?.blocked_by });
  revalidatePath("/app/admin", "layout");
  return { ok: true, info: "Bloqueo quitado." };
}
