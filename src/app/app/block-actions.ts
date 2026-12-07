"use server";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { audit } from "@/lib/audit";
import { permissionError } from "@/lib/admin-permissions";

type Res = { ok: boolean; error?: string; info?: string };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Bloqueos (App Store 1.2, 07/11/2026). «Bloquear» se quitó el 06/12/2026 (C8 / A12 de la auditoría de Joan, decisión
 * 2: solo un «Reportar» discreto en la app de iOS). Los bloqueos que ya existían se conservan como historial y ya no
 * impiden nada; el admin los sigue viendo y los puede quitar.
 */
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
