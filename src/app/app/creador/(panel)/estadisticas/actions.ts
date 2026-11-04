"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { logActivity } from "@/lib/db";
import { creatorCannot, removeUpload, toUserError, verifyUpload } from "@/lib/creator/server";
import { fail, ok, type ActionResult } from "@/lib/creator/result";

/**
 * Registra una grabación de estadísticas ya subida. El periodo queda vacío hasta que el equipo la revise e indique
 * el real (#116); la RLS limita a 3 grabaciones pendientes. El archivo se comprueba (tipo y tamaño) y, si algo
 * falla, se borra (#104).
 */
export async function registerStatsUpload(input: { path: string; note?: string }): Promise<ActionResult> {
  const s = await requireRole("creator");
  const p = z.object({ path: z.string().min(5).max(300), note: z.string().trim().max(500, "La nota admite 500 caracteres.").optional() }).safeParse(input);
  if (!p.success) {
    await removeUpload("stats", s.userId, input.path);
    return fail(p.error.issues[0]?.message ?? "Archivo no válido.");
  }
  const blocked = await creatorCannot(s.userId, "profile");
  if (blocked) {
    await removeUpload("stats", s.userId, p.data.path);
    return fail(blocked);
  }
  const bad = await verifyUpload("stats", s.userId, p.data.path);
  if (bad) return fail(bad);
  const supabase = await createClient();
  const { error } = await supabase.from("stats_uploads").insert({ creator_id: s.userId, video_path: p.data.path, note: p.data.note || null });
  if (error) {
    await removeUpload("stats", s.userId, p.data.path);
    // 42501: la política solo deja tener 3 grabaciones pendientes.
    return fail(error.code === "42501" ? "Ya tienes 3 grabaciones pendientes de revisar. Espera a que las revisemos (o borra alguna) antes de subir otra." : toUserError(error, "registerStatsUpload"));
  }
  await logActivity(s.userId, "stats.upload", "creator", s.userId);
  revalidatePath("/app/creador/estadisticas");
  revalidatePath("/app/creador");
  return ok();
}

/** Borra una grabación aún pendiente: primero el archivo y después la fila (#104, #118). */
export async function deleteStatsUpload(id: string): Promise<ActionResult> {
  const s = await requireRole("creator");
  if (!z.uuid().safeParse(id).success) return fail("Grabación no encontrada.");
  const supabase = await createClient();
  const { data: row } = await supabase.from("stats_uploads").select("id, video_path, status").eq("id", id).eq("creator_id", s.userId).maybeSingle();
  if (!row) return fail("Grabación no encontrada. Recarga la página.");
  if (row.status !== "pending") return fail("Ya está revisada; no se puede borrar.");
  // La política de Storage solo deja borrarla mientras la fila siga pendiente: archivo primero.
  const { error: e1 } = await supabase.storage.from("privado").remove([row.video_path]);
  if (e1) return fail(toUserError(e1, "deleteStatsUpload: archivo", "No se ha podido borrar el archivo. Inténtalo de nuevo."));
  const { error } = await supabase.from("stats_uploads").delete().eq("id", id).eq("status", "pending");
  if (error) {
    // El archivo ya no está: la fila se quita con la service role para no dejarla apuntando a nada.
    const { error: e2 } = await createAdminClient().from("stats_uploads").delete().eq("id", id).eq("creator_id", s.userId).eq("status", "pending");
    if (e2) return fail(toUserError(e2, "deleteStatsUpload"));
  }
  revalidatePath("/app/creador/estadisticas");
  revalidatePath("/app/creador");
  return ok();
}
