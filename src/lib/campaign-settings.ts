import "server-only";
import { cache } from "react";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Clave privada `campaigns` de la tabla config (Admin → Parámetros → Vídeos y bonus).
 * La leen también las funciones SQL (campaign_setting): approve_video, verify_publication y evaluate_video_bonus.
 *
 *  · pay_on: cuándo se abona el vídeo al creador. 'approval' (por defecto, como hasta ahora) = al aprobar el
 *    borrador; 'publication' = al verificar la publicación. Pendiente de decidir en #288: el cambio es solo
 *    este valor, el resto del flujo ya está preparado.
 *  · publish_days: días para publicar tras la aprobación del borrador; publish_grace_hours: margen al verificar.
 *  · bonus_day: día (desde la publicación) en que se calcula el bonus.
 *  · auto_verify: verificar los enlaces automáticamente (TikTok con Chartex; Instagram y YouTube con Apify), si hay clave.
 */
export interface CampaignFlowSettings {
  pay_on: "approval" | "publication";
  publish_days: number;
  publish_grace_hours: number;
  bonus_day: number;
  auto_verify: boolean;
}

export const DEFAULT_CAMPAIGN_FLOW: CampaignFlowSettings = { pay_on: "approval", publish_days: 3, publish_grace_hours: 24, bonus_day: 30, auto_verify: true };

export function parseCampaignFlow(v: unknown): CampaignFlowSettings {
  const o = v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  const int = (x: unknown, d: number, min: number, max: number) => (typeof x === "number" && Number.isFinite(x) ? Math.min(max, Math.max(min, Math.round(x))) : d);
  return {
    pay_on: o.pay_on === "publication" ? "publication" : "approval",
    publish_days: int(o.publish_days, DEFAULT_CAMPAIGN_FLOW.publish_days, 1, 60),
    publish_grace_hours: int(o.publish_grace_hours, DEFAULT_CAMPAIGN_FLOW.publish_grace_hours, 0, 240),
    bonus_day: int(o.bonus_day, DEFAULT_CAMPAIGN_FLOW.bonus_day, 1, 120),
    auto_verify: typeof o.auto_verify === "boolean" ? o.auto_verify : DEFAULT_CAMPAIGN_FLOW.auto_verify,
  };
}

/**
 * Lectura estricta para Admin → Parámetros: si la consulta falla, error (no los valores por defecto). Así el formulario
 * no enseña 3 días / día 30 como si fueran los reales y un «Guardar» no los pisa.
 */
export async function readCampaignFlow(): Promise<{ ok: true; flow: CampaignFlowSettings } | { ok: false; error: string }> {
  try {
    const { data, error } = await createAdminClient().from("config").select("value").eq("key", "campaigns").maybeSingle();
    if (error) return { ok: false, error: error.message };
    return { ok: true, flow: parseCampaignFlow(data?.value) };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Error leyendo la configuración" };
  }
}

/** Para los paneles y avisos: si la lectura falla, los valores por defecto (a propósito: no se rompe la página). */
export const getCampaignFlow = cache(async (): Promise<CampaignFlowSettings> => {
  try {
    const { data } = await createAdminClient().from("config").select("value").eq("key", "campaigns").maybeSingle();
    return parseCampaignFlow(data?.value);
  } catch {
    return DEFAULT_CAMPAIGN_FLOW;
  }
});
