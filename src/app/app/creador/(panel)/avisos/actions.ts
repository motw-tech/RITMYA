"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { reportError } from "@/lib/db";

/**
 * Al abrir Avisos, todos los suyos sin leer hasta el más reciente que se ha enseñado quedan leídos (LOG-08 de Codex: antes
 * solo los 100 de la pantalla, y con más quedaban cientos sin leer para siempre). Los que lleguen después de `until`
 * siguen sin leer. En una acción para que el contador del menú baje en el acto; en modo vista no se escribe nada.
 */
export async function markCreatorNoticesRead(until: string): Promise<void> {
  const s = await requireRole("creator");
  if (s.viewingAs) return;
  const p = z.string().datetime({ offset: true }).safeParse(until);
  if (!p.success) return;
  const { error } = await createAdminClient().from("creator_notifications").update({ read_at: new Date().toISOString() }).eq("creator_id", s.userId).lte("created_at", p.data).is("read_at", null);
  if (error) return reportError("markCreatorNoticesRead", error);
  revalidatePath("/app/creador", "layout");
}
