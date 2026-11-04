"use server";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { permissionError } from "@/lib/admin-permissions";
import { saveConfig } from "@/lib/config-write";

const flowSchema = z.object({
  pay_on: z.enum(["approval", "publication"]),
  publish_days: z.coerce.number().int().min(1).max(60),
  publish_grace_hours: z.coerce.number().int().min(0).max(240),
  bonus_day: z.coerce.number().int().min(7).max(120),
  auto_verify: z.boolean(),
});

/**
 * Guarda la clave `campaigns` (flujo de vídeos y bonus). La leen también las funciones SQL (cuándo se paga un vídeo,
 * plazo para publicar y día del bonus): exige «Cambiar parámetros», registra antes → después y no pisa una versión
 * que otra persona haya cambiado (#303).
 */
export async function saveCampaignFlow(input: unknown, version: string | null): Promise<{ ok: boolean; error?: string; version?: string }> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "config.edit");
  if (denied) return { ok: false, error: denied };
  const p = flowSchema.safeParse(input);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Revisa los campos" };
  const r = await saveConfig("campaigns", p.data, s.userId, {
    expectedUpdatedAt: version,
    description: "Flujo de vídeos: momento del abono, plazo para publicar tras la aprobación y día del bonus",
    revalidate: [["/app", "layout"]],
  });
  return r.ok ? { ok: true, version: r.updatedAt } : { ok: false, error: r.error };
}
