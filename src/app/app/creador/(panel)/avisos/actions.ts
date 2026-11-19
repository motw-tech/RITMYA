"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { reportError } from "@/lib/db";

/**
 * Marca como leídos los avisos que se acaban de enseñar (como en el panel del artista): en una acción para que el
 * contador del menú baje en el acto. Solo los suyos; en modo vista no se escribe nada.
 */
export async function markCreatorNoticesRead(ids: string[]): Promise<void> {
  const s = await requireRole("creator");
  if (s.viewingAs) return;
  const p = z.array(z.string().uuid()).max(200).safeParse(ids);
  if (!p.success || !p.data.length) return;
  const { error } = await createAdminClient().from("creator_notifications").update({ read_at: new Date().toISOString() }).eq("creator_id", s.userId).in("id", p.data).is("read_at", null);
  if (error) return reportError("markCreatorNoticesRead", error);
  revalidatePath("/app/creador", "layout");
}
