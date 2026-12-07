"use server";
import { invalid, z } from "@/lib/validation";
import { requireRole } from "@/lib/auth";
import { permissionError } from "@/lib/admin-permissions";
import { saveConfig } from "@/lib/config-write";
import { FLOW_LIMITS, PRIZE_RATIO_LIMITS } from "@/lib/campaign-flow-limits";

// Números obligatorios y enteros: el formulario envía null si el campo está vacío (vacío no es 0). Límites = FLOW_LIMITS.
const int = (label: string, [min, max]: readonly [number, number]) =>
  z.number(`${label}: escribe un número.`).int(`${label}: tiene que ser un número entero.`).min(min, `${label}: mínimo ${min}.`).max(max, `${label}: máximo ${max}.`);

const flowSchema = z.object({
  pay_on: z.enum(["approval", "publication"]),
  publish_days: int("Días para publicar", FLOW_LIMITS.publish_days),
  publish_grace_hours: int("Margen al verificar", FLOW_LIMITS.publish_grace_hours),
  bonus_day: int("Día del bonus", FLOW_LIMITS.bonus_day),
  auto_verify: z.boolean(),
  counter_hours: int("Horas para responder a una contraoferta", FLOW_LIMITS.counter_hours),
  counter_warn_hours: int("Aviso antes de que caduque una contraoferta", FLOW_LIMITS.counter_warn_hours),
  extend_window_hours: int("Horas del artista para dar más tiempo", FLOW_LIMITS.extend_window_hours),
  extend_hours: int("Tiempo extra", FLOW_LIMITS.extend_hours),
  review_hours: int("Horas para revisar un vídeo", FLOW_LIMITS.review_hours),
  payout_check_publications: z.boolean(),
  min_budget_eur: int("Presupuesto mínimo", FLOW_LIMITS.min_budget_eur),
  prize_min_ratio: z
    .number("Mínimo para el ranking: escribe un número.")
    .min(PRIZE_RATIO_LIMITS[0], `Mínimo para el ranking: mínimo ${PRIZE_RATIO_LIMITS[0]}.`)
    .max(PRIZE_RATIO_LIMITS[1], `Mínimo para el ranking: máximo ${PRIZE_RATIO_LIMITS[1]}.`)
    .refine((n) => Math.abs(Math.round(n * 100) - n * 100) < 1e-6, "Mínimo para el ranking: como mucho dos decimales."),
  prize_settle_days: int("Días para repartir los premios", FLOW_LIMITS.prize_settle_days),
  block_below_range: z.boolean(),
  stats_refresh_days: int("Días entre lecturas de cifras", FLOW_LIMITS.stats_refresh_days),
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
    description: "Flujo de vídeos: momento del abono, plazos (contraoferta, entrega, tiempo extra, revisión), publicación y día del bonus",
    revalidate: [["/app", "layout"]],
  });
  return r.ok ? { ok: true, version: r.updatedAt } : { ok: false, error: r.error };
}
