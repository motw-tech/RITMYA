"use server";
import { invalid, z } from "@/lib/validation";
import { requireRole } from "@/lib/auth";
import { permissionError } from "@/lib/admin-permissions";
import { saveConfig } from "@/lib/config-write";
import { FLOW_LIMITS } from "@/lib/campaign-flow-limits";

// Números obligatorios y enteros: el formulario envía null si el campo está vacío (vacío no es 0). Límites = FLOW_LIMITS.
const int = (label: string, [min, max]: readonly [number, number]) =>
  z.number(`${label}: escribe un número.`).int(`${label}: tiene que ser un número entero.`).min(min, `${label}: mínimo ${min}.`).max(max, `${label}: máximo ${max}.`);

const flowSchema = z.object({
  pay_on: z.enum(["approval", "publication"]),
  publish_days: int("Días para publicar", FLOW_LIMITS.publish_days),
  publish_grace_hours: int("Margen al verificar", FLOW_LIMITS.publish_grace_hours),
  bonus_day: int("Día del bonus", FLOW_LIMITS.bonus_day),
  auto_verify: z.boolean(),
});

/**
 * Guarda la clave `campaigns` (flujo de vídeos y bonus). La leen también las funciones SQL (cuándo se paga un vídeo,
 * plazo para publicar y día del bonus): exige «Cambiar parámetros», registra antes → después y no pisa una versión
 * que otra persona haya cambiado (#303).
 */
export async function saveCampaignFlow(input: unknown, version: string | null): Promise<{ ok: boolean; error?: string; version?: string; fieldErrors?: Record<string, string> }> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "config.edit");
  if (denied) return { ok: false, error: denied };
  const p = flowSchema.safeParse(input);
  if (!p.success) {
    const r = invalid(p.error);
    return { ok: false, error: r.error, fieldErrors: r.fieldErrors };
  }
  const r = await saveConfig("campaigns", p.data, s.userId, {
    expectedUpdatedAt: version,
    description: "Flujo de vídeos: momento del abono, plazo para publicar tras la aprobación y día del bonus",
    revalidate: [["/app", "layout"]],
  });
  return r.ok ? { ok: true, version: r.updatedAt } : { ok: false, error: r.error };
}
