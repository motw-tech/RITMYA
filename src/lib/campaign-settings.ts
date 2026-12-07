import "server-only";
import { cache } from "react";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Clave privada `campaigns` de la tabla config (Admin → Parámetros → Vídeos y bonus).
 * La leen también las funciones SQL (campaign_setting): approve_video, verify_publication y evaluate_video_bonus.
 *
 *  · pay_on: cuándo se abona el vídeo al creador. 'approval' (por defecto; decisión 4 de la auditoría de Joan,
 *    06/12/2026) = al aprobar el vídeo; 'publication' = al verificar la publicación.
 *  · publish_days: días para publicar tras la aprobación del borrador; publish_grace_hours: margen al verificar.
 *  · bonus_day: día (desde la publicación) en que se calcula el bonus.
 *  · auto_verify: verificar los enlaces automáticamente (TikTok con Chartex; Instagram y YouTube con Apify), si hay clave.
 *  · Plazos automáticos (auditoría de Joan, 05/12/2026; tarea horaria «plazos», expire_deadlines_queued):
 *    counter_hours (24): para responder a una contraoferta, o sale; extend_window_hours (24): para que el artista le dé
 *    más tiempo a un creador fuera de plazo, o sale; extend_hours (24): el tiempo extra (una vez); review_hours (72):
 *    un vídeo enviado sin revisar se aprueba solo (0 = nunca); counter_warn_hours (1, de 0 a 23): cuántas horas antes
 *    de caducar una contraoferta se avisa al creador (0 = sin aviso; en SQL, campaign_hours('counter_warn_hours', 1, 0, 23)).
 *  · payout_check_publications (true): antes de un cobro se vuelven a leer los vídeos que se cobran y no se paga lo de
 *    los borrados o archivados (AD3 de la auditoría de Joan, 06/12/2026; creator_request_payout lo lee igual en SQL).
 *  · Reglas de campaña y precio (fase 5 de la auditoría de Joan, 06/12/2026):
 *    min_budget_eur (500): presupuesto mínimo de una campaña, en lo que escribe el artista (con el % de servicio
 *    dentro; 0 = sin mínimo); prize_min_ratio (1,1): solo entran en el ranking de premios los vídeos con al menos ese
 *    múltiplo de la media del creador; prize_settle_days (3): días tras el cierre en que se reparte el ranking;
 *    block_below_range (true): ni la propuesta, ni la contraoferta, ni la aceptación bajan del mínimo del rango del
 *    creador (el rango se guarda al proponer); stats_refresh_days (7): cada cuánto se vuelven a leer las cifras de un
 *    creador (solo y a mano).
 */
export interface CampaignFlowSettings {
  pay_on: "approval" | "publication";
  publish_days: number;
  publish_grace_hours: number;
  bonus_day: number;
  auto_verify: boolean;
  counter_hours: number;
  counter_warn_hours: number;
  extend_window_hours: number;
  extend_hours: number;
  review_hours: number;
  payout_check_publications: boolean;
  min_budget_eur: number;
  prize_min_ratio: number;
  prize_settle_days: number;
  block_below_range: boolean;
  stats_refresh_days: number;
}

export const DEFAULT_CAMPAIGN_FLOW: CampaignFlowSettings = { pay_on: "approval", publish_days: 3, publish_grace_hours: 24, bonus_day: 30, auto_verify: true, counter_hours: 24, counter_warn_hours: 1, extend_window_hours: 24, extend_hours: 24, review_hours: 72, payout_check_publications: true, min_budget_eur: 500, prize_min_ratio: 1.1, prize_settle_days: 3, block_below_range: true, stats_refresh_days: 7 };

export function parseCampaignFlow(v: unknown): CampaignFlowSettings {
  const o = v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  const int = (x: unknown, d: number, min: number, max: number) => (typeof x === "number" && Number.isFinite(x) ? Math.min(max, Math.max(min, Math.round(x))) : d);
  return {
    pay_on: o.pay_on === "publication" ? "publication" : "approval",
    publish_days: int(o.publish_days, DEFAULT_CAMPAIGN_FLOW.publish_days, 1, 60),
    publish_grace_hours: int(o.publish_grace_hours, DEFAULT_CAMPAIGN_FLOW.publish_grace_hours, 0, 240),
    bonus_day: int(o.bonus_day, DEFAULT_CAMPAIGN_FLOW.bonus_day, 1, 120),
    auto_verify: typeof o.auto_verify === "boolean" ? o.auto_verify : DEFAULT_CAMPAIGN_FLOW.auto_verify,
    // Mismos límites que campaign_hours (SQL) y FLOW_LIMITS.
    counter_hours: int(o.counter_hours, DEFAULT_CAMPAIGN_FLOW.counter_hours, 1, 168),
    counter_warn_hours: int(o.counter_warn_hours, DEFAULT_CAMPAIGN_FLOW.counter_warn_hours, 0, 23),
    extend_window_hours: int(o.extend_window_hours, DEFAULT_CAMPAIGN_FLOW.extend_window_hours, 1, 168),
    extend_hours: int(o.extend_hours, DEFAULT_CAMPAIGN_FLOW.extend_hours, 1, 168),
    review_hours: int(o.review_hours, DEFAULT_CAMPAIGN_FLOW.review_hours, 0, 720),
    payout_check_publications: typeof o.payout_check_publications === "boolean" ? o.payout_check_publications : DEFAULT_CAMPAIGN_FLOW.payout_check_publications,
    // Mismos límites que FLOW_LIMITS y que las lecturas en SQL (20261208100000_reglas_campana_precio.sql).
    min_budget_eur: int(o.min_budget_eur, DEFAULT_CAMPAIGN_FLOW.min_budget_eur, 0, 100_000),
    prize_min_ratio: typeof o.prize_min_ratio === "number" && Number.isFinite(o.prize_min_ratio) ? Math.min(5, Math.max(0, Math.round(o.prize_min_ratio * 100) / 100)) : DEFAULT_CAMPAIGN_FLOW.prize_min_ratio,
    prize_settle_days: int(o.prize_settle_days, DEFAULT_CAMPAIGN_FLOW.prize_settle_days, 1, 30),
    block_below_range: typeof o.block_below_range === "boolean" ? o.block_below_range : DEFAULT_CAMPAIGN_FLOW.block_below_range,
    stats_refresh_days: int(o.stats_refresh_days, DEFAULT_CAMPAIGN_FLOW.stats_refresh_days, 1, 60),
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
