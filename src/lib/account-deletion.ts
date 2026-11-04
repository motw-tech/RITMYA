import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { checked, logActivity, reportError } from "@/lib/db";

/**
 * Baja de un creador (#19, #35). Los registros económicos (movimientos, cobros, facturas, vídeos aprobados)
 * se conservan por obligación fiscal (RGPD art. 17.3.b): si existen, la cuenta se anonimiza y se banea en Auth
 * en lugar de borrarse. Si no hay ninguna actividad económica, se borra entera. En ambos casos se eliminan de
 * Storage los archivos personales que no justifican ningún pago.
 */
export async function removeCreatorAccount(userId: string, actorId: string, reason: string): Promise<{ ok: boolean; error?: string; mode?: "deleted" | "anonymized" }> {
  const admin = createAdminClient();
  const { data: open } = await admin.from("payouts").select("id").eq("creator_id", userId).in("status", ["requested", "invoice_received"]).limit(1);
  if (open?.length) return { ok: false, error: "Hay un cobro en curso: hay que pagarlo o rechazarlo antes de dar de baja la cuenta." };

  const count = async (table: "earnings" | "payouts" | "campaign_videos" | "campaign_applications", col: string) => {
    const { count: n } = await admin.from(table).select("id", { count: "exact", head: true }).eq(col, userId);
    return n ?? 0;
  };
  const [earnings, payouts, videos, apps, referred] = await Promise.all([
    count("earnings", "creator_id"),
    count("payouts", "creator_id"),
    count("campaign_videos", "creator_id"),
    count("campaign_applications", "creator_id"),
    admin.from("earnings").select("id", { count: "exact", head: true }).eq("source_creator_id", userId).then((r) => r.count ?? 0),
  ]);
  const hasHistory = earnings + payouts + videos + apps + referred > 0;

  // Archivos que se conservan: facturas de cobros y vídeos aprobados/anulados (justifican pagos).
  const [{ data: keepPayouts }, { data: keepVideos }] = await Promise.all([
    admin.from("payouts").select("invoice_path").eq("creator_id", userId).not("invoice_path", "is", null),
    admin.from("campaign_videos").select("file_path").eq("creator_id", userId).in("status", ["approved", "cancelled"]).not("file_path", "is", null),
  ]);
  const keep = new Set<string>([...(keepPayouts ?? []).map((p) => p.invoice_path ?? ""), ...(keepVideos ?? []).map((v) => v.file_path ?? "")]);
  await removeFiles("privado", [`${userId}/stats`, `${userId}/videos`, `${userId}/facturas`], keep);
  await removeFiles("media", [`avatars/${userId}`], new Set());

  if (!hasHistory) {
    const { error } = await admin.auth.admin.deleteUser(userId);
    if (error) return { ok: false, error: error.message };
    await logActivity(actorId === userId ? null : actorId, "creator.delete", "creator", userId, { reason });
    return { ok: true, mode: "deleted" };
  }

  // Anonimizar: fuera los datos personales que no hacen falta para la contabilidad.
  const now = new Date().toISOString();
  checked("baja: retirar propuestas", await admin.from("campaign_applications").update({ status: "withdrawn", counter_note: "Cuenta dada de baja", decided_at: now }).eq("creator_id", userId).in("status", ["requested", "countered", "accepted"]));
  checked("baja: rechazar vídeos pendientes", await admin.from("campaign_videos").update({ status: "rejected", org_comment: "El creador dio de baja su cuenta" }).eq("creator_id", userId).in("status", ["submitted", "changes_requested"]));
  checked("baja: cuentas sociales", await admin.from("creator_accounts").delete().eq("creator_id", userId));
  checked("baja: estadísticas", await admin.from("stats_uploads").delete().eq("creator_id", userId));
  checked("baja: notas internas", await admin.from("creator_private").delete().eq("user_id", userId));
  const { error: e1 } = await admin
    .from("creators")
    .update({ display_name: "Creador dado de baja", avatar_url: null, niches: [], review_status: "suspended", review_note: "Cuenta dada de baja", fiscal: payouts > 0 ? undefined : null })
    .eq("user_id", userId);
  if (e1) return { ok: false, error: e1.message };
  const { error: e2 } = await admin.from("profiles").update({ full_name: "Usuario dado de baja", status: "suspended", suspended_reason: "Cuenta dada de baja" }).eq("id", userId);
  if (e2) return { ok: false, error: e2.message };
  const { error: e3 } = await admin.auth.admin.updateUserById(userId, {
    email: `baja-${userId}@usuarios.viralizamos.invalid`,
    email_confirm: true,
    ban_duration: "876000h",
    user_metadata: { deleted: true },
  });
  if (e3) reportError("baja: auth", e3, { userId });
  await logActivity(actorId === userId ? null : actorId, "creator.anonymized", "creator", userId, { reason, earnings, payouts, videos });
  return { ok: true, mode: "anonymized" };
}

/** Borra los archivos de las carpetas indicadas salvo los de `keep`. */
async function removeFiles(bucket: "privado" | "media", folders: string[], keep: Set<string>) {
  const admin = createAdminClient();
  for (const folder of folders) {
    const { data, error } = await admin.storage.from(bucket).list(folder, { limit: 1000 });
    if (error) {
      reportError(`baja: listar ${bucket}/${folder}`, error);
      continue;
    }
    const paths = (data ?? []).filter((f) => f.id).map((f) => `${folder}/${f.name}`).filter((p) => !keep.has(p));
    if (paths.length) {
      const { error: e } = await admin.storage.from(bucket).remove(paths);
      if (e) reportError(`baja: borrar ${bucket}/${folder}`, e);
    }
  }
}
