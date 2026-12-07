"use server";
import { getSession } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { fail, ok, type ActionResult } from "@/lib/creator/result";
import { isReportReason, reportReasonLabel, type ReportTarget } from "@/lib/reports";
import { reportError } from "@/lib/db";

const DAILY_LIMIT = 10;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Reportar una campaña (creadores) o a un creador (artistas). App Store 1.2. Llega a la bandeja del admin y se avisa
 * por email a los admins. Repetir el mismo reporte abierto no la duplica.
 */
export async function reportContent(input: { target: ReportTarget; id: string; reason: string; details?: string }): Promise<ActionResult> {
  const s = await getSession();
  if (!s || s.viewingAs) return fail("Tienes que entrar con tu cuenta para reportar.");
  if (input.target !== "campaign" && input.target !== "creator") return fail("Reporte no válido.");
  if (!UUID.test(String(input.id))) return fail("Reporte no válido.");
  if (!isReportReason(input.reason)) return fail("Elige un motivo.");
  if (input.target === "campaign" && s.profile.role !== "creator") return fail("Solo los creadores pueden reportar una campaña.");
  if (input.target === "creator" && s.profile.role !== "artist") return fail("Solo los artistas pueden reportar a un creador.");
  if (input.target === "creator" && input.id === s.userId) return fail("No puedes reportarte a ti mismo.");
  const details = String(input.details ?? "").trim().slice(0, 1000) || null;

  const admin = createAdminClient();
  // El objeto tiene que existir (y no inventarse ids).
  const exists =
    input.target === "campaign"
      ? await admin.from("campaigns").select("id, name").eq("id", input.id).maybeSingle()
      : await admin.from("creators").select("user_id, display_name").eq("user_id", input.id).maybeSingle();
  if (exists.error || !exists.data) return fail("No encontramos lo que quieres reportar.");

  // Contra el abuso: como mucho 10 reportes al día por persona, y un solo aviso por email a los admins cada hora.
  const since = (h: number) => new Date(Date.now() - h * 3600_000).toISOString();
  const [{ count: today }, { count: lastHour }] = await Promise.all([
    admin.from("reports").select("id", { count: "exact", head: true }).eq("reporter_id", s.userId).gt("created_at", since(24)),
    admin.from("reports").select("id", { count: "exact", head: true }).eq("reporter_id", s.userId).gt("created_at", since(1)),
  ]);
  if ((today ?? 0) >= DAILY_LIMIT) return fail("Has enviado muchos reportes hoy. Si es urgente, escríbenos a hola@ritmya.com.");
  const { error } = await admin.from("reports").insert({ reporter_id: s.userId, target_type: input.target, target_id: input.id, reason: input.reason, details });
  // 23505 = ya había un reporte abierto suyo sobre lo mismo: para quien reporta es lo mismo que enviarla.
  if (error && error.code !== "23505") {
    reportError("reporte", error, { target: input.target, id: input.id });
    return fail("No se ha podido enviar el reporte. Inténtalo de nuevo o escríbenos a hola@ritmya.com.");
  }
  if (!error && !lastHour) {
    const name = "name" in exists.data ? exists.data.name : (exists.data.display_name ?? "creador");
    const { mailAdmins } = await import("@/lib/campaign-flow");
    mailAdmins(
      "reporte",
      { name: s.profile.full_name ?? s.email, email: s.email },
      `Nuevo reporte de ${input.target === "campaign" ? "la campaña" : "el creador"} «${name}»: ${reportReasonLabel(input.reason)}.${details ? `\n\n${details}` : ""}`,
    );
  }
  return ok();
}
