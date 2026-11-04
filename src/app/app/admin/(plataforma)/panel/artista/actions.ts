"use server";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { ARTIST_HELP_KEY, artistHelpSchema } from "@/lib/artist-help";
import type { Json } from "@/lib/database.types";

/** Guarda la ayuda del panel del artista (#249). */
export async function saveArtistHelp(input: unknown): Promise<{ ok: boolean; error?: string }> {
  const s = await requireRole("admin");
  const p = artistHelpSchema.safeParse(input);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Revisa los campos" };
  const admin = createAdminClient();
  const { error } = await admin.from("config").upsert({ key: ARTIST_HELP_KEY, value: p.data as Json, description: "Panel del artista: ayuda y preguntas frecuentes", updated_at: new Date().toISOString() });
  if (error) return { ok: false, error: error.message };
  await admin.from("activity_log").insert({ actor_id: s.userId, action: "config.update", object_type: "config", object_id: ARTIST_HELP_KEY, details: null });
  revalidatePath("/app/artista/ayuda");
  return { ok: true };
}
