"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { getMyOrg } from "@/lib/orgs";
import { createAdminClient } from "@/lib/supabase/admin";
import { reportError } from "@/lib/db";

/**
 * Marca como leídos los avisos que se acaban de enseñar en Avisos. Va en una acción (no al pintar la página) para que
 * el contador del menú se actualice en el momento: la página llama a router.refresh() después. En modo vista no se
 * escribe nada en nombre de la persona.
 */
export async function markNoticesRead(ids: string[]): Promise<void> {
  const s = await requireRole("artist");
  if (s.viewingAs) return;
  const p = z.array(z.string().uuid()).max(200).safeParse(ids);
  if (!p.success || !p.data.length) return;
  const bundle = await getMyOrg(s);
  if (!bundle) return;
  const admin = createAdminClient();
  // Solo avisos de su organización (para todos o para esta persona).
  const { data: own, error } = await admin.from("org_notifications").select("id").eq("org_id", bundle.org.id).or(`user_id.is.null,user_id.eq.${s.userId}`).in("id", p.data);
  if (error) return reportError("markNoticesRead", error);
  if (!own?.length) return;
  const { error: upErr } = await admin.from("org_notification_reads").upsert(own.map((n) => ({ notification_id: n.id, user_id: s.userId })), { onConflict: "notification_id,user_id", ignoreDuplicates: true });
  if (upErr) return reportError("markNoticesRead: guardar", upErr);
  revalidatePath("/app/artista", "layout");
}
