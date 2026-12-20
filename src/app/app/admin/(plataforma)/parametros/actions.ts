"use server";
import { after } from "next/server";
import { requireRole } from "@/lib/auth";
import { saveConfig } from "@/lib/config-write";
import { DEFAULT_COMMISSIONS } from "@/lib/config";
import { permissionError } from "@/lib/admin-permissions";
import { planRecompute, runRecompute, type RecomputePlan } from "@/lib/price-recompute";
import { reportError } from "@/lib/db";
import { invalid, z } from "@/lib/validation";
import { prizeSplitAddsUp } from "@/lib/prizes";
import type { ActionState } from "@/lib/action-state";
import { createAdminClient } from "@/lib/supabase/admin";
import { measureAndStoreAccount, scrapeErrorMessage } from "@/lib/metrics";
import { audit } from "@/lib/audit";

/** Resultado del guardado: con la nueva versión, para el siguiente guardado (bloqueo optimista, #174). */
export interface SaveResult extends ActionState {
  version?: string | null;
}

// Números obligatorios: un campo vacío no se convierte en 0 (#167); el formulario envía null si está vacío.
const num = (label: string) => z.number(`${label}: escribe un número.`);

const pricingSchema = z
  .object({
    cpm_eur: num("CPM").min(0.1).max(1000),
    min_eur: num("Precio mínimo").min(0).max(100_000),
    max_eur: num("Precio máximo").min(1).max(1_000_000),
    round_to_eur: num("Redondeo").min(1).max(1000),
    min_videos: num("Vídeos mínimos").int().min(1).max(100),
    creator_min_pct: num("Bajar hasta").int().min(1).max(100),
    creator_max_pct: num("Subir hasta").int().min(100).max(1000),
    cpm_photo_trend: num("CPM de fotos").min(0.1).max(1000),
    cpm_lipsync: num("CPM de lip sync").min(0.1).max(1000),
    cpm_dance_trend: num("CPM de baile").min(0.1).max(1000),
  })
  .refine((v) => v.max_eur >= v.min_eur, { message: "El máximo debe ser mayor o igual que el mínimo.", path: ["max_eur"] });

const commissionsSchema = z
  .object({
    artist_pct: num("Servicio al artista").min(0).max(90),
    creator_withdraw_pct: num("Gestión al creador").min(0).max(90),
    creator_markup_pct: num("Sobreprecio al creador").min(0).max(50),
    creator_fee_pct: num("Comisión al creador").min(0).max(50),
    payout_wait_days: num("Días para cobrar sin comisión").int().min(0).max(120),
    early_payout_pct: num("Cobro anticipado").min(0).max(50),
    early_payout_min_eur: num("Mínimo del cobro anticipado").min(0).max(100_000),
    bank_transfer_fee_eur: num("Comisión de transferencia a otro banco").min(0).max(50),
    prize_pool_pct: num("Bolsa de premios").min(0).max(50),
    prize_pool_max_eur: num("Tope de la bolsa de premios").min(0).max(100000),
    prize_first_pct: num("Premio del 1.º").min(0).max(50),
    prize_second_pct: num("Premio del 2.º").min(0).max(50),
    prize_third_pct: num("Premio del 3.º").min(0).max(50),
    referral_creator_pct: num("Referidos de creadores").min(0).max(50),
    referral_creator_first_n: num("Invitados con ese %").int().min(0).max(1000),
    referral_creator_campaigns: num("Campañas de cada invitado").int().min(0).max(100),
    referral_creator_top_pct: num("Referidos de creadores, a partir del siguiente").min(0).max(50),
    referral_creator_top_campaigns: num("Campañas de cada invitado (a partir del siguiente)").int().min(0).max(100),
    referral_artist_pct_1: num("Referidos de artistas, primer tramo").min(0).max(50),
    referral_artist_pct_2: num("Referidos de artistas, segundo tramo").min(0).max(50),
    referral_artist_pct_3: num("Referidos de artistas, tercer tramo").min(0).max(50),
    referral_artist_months_1: num("Fin del primer tramo (meses)").int().min(0).max(60),
    referral_artist_months_2: num("Fin del segundo tramo (meses)").int().min(0).max(60),
    referral_artist_months_3: num("Fin del tercer tramo (meses)").int().min(0).max(60),
  })
  // El reparto (1.º + 2.º + 3.º) es la bolsa de premios entera (prizeSplitAddsUp; SQL lo vuelve a comprobar en prize_settings).
  // Tramos de referidos de artistas en orden (cada uno termina después del anterior; 0 = sin ese tramo).
  .refine((v) => (!v.referral_artist_months_2 || v.referral_artist_months_1 <= v.referral_artist_months_2) && (!v.referral_artist_months_3 || (v.referral_artist_months_2 || v.referral_artist_months_1) <= v.referral_artist_months_3), { message: "Los tramos de referidos de artistas tienen que ir en orden: cada uno termina después del anterior.", path: ["referral_artist_months_2"] })
  .refine((v) => prizeSplitAddsUp(v), { message: "El reparto (1.º + 2.º + 3.º) tiene que sumar el % de la bolsa de premios.", path: ["prize_third_pct"] })
  .refine((v) => v.prize_first_pct >= v.prize_second_pct && v.prize_second_pct >= v.prize_third_pct, { message: "Cada puesto no puede llevarse más que el anterior.", path: ["prize_second_pct"] });

/**
 * Comisiones que aparecen en los términos ({comision_servicio}, {comision_retirada}, {referidos_*}, {bonus_bolsa} y
 * {premio_1}/{premio_2}/{premio_3}, {tope_premios} y los tramos de referidos): cambiarlas publica una versión nueva de los términos.
 */
const LEGAL_COMMISSION_FIELDS = ["artist_pct", "creator_markup_pct", "creator_fee_pct", "payout_wait_days", "early_payout_pct", "early_payout_min_eur", "bank_transfer_fee_eur", "referral_creator_pct", "referral_creator_first_n", "referral_creator_campaigns", "referral_creator_top_pct", "referral_creator_top_campaigns", "referral_artist_pct_1", "referral_artist_pct_2", "referral_artist_pct_3", "referral_artist_months_1", "referral_artist_months_2", "referral_artist_months_3", "prize_pool_pct", "prize_pool_max_eur", "prize_first_pct", "prize_second_pct", "prize_third_pct"];
const TERMS_BUMPED = "Se ha publicado una versión nueva de los términos: creadores y artistas tendrán que aceptarlos de nuevo al entrar.";

/** Rutas que usan precios o comisiones (no todo el sitio) (#189). */
const PUBLIC_PATHS: [string, "page" | "layout"][] = [["/", "page"], ["/precios", "page"], ["/creadores", "page"], ["/artistas", "page"], ["/como-funciona", "page"], ["/legal", "page"]];

// requireRole va antes que cualquier validación (#157).
export async function savePricing(input: unknown, version: string | null): Promise<SaveResult> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "config.edit");
  if (denied) return { error: denied };
  const p = pricingSchema.safeParse(input);
  if (!p.success) return invalid(p.error);
  const r = await saveConfig("pricing", p.data, s.userId, { expectedUpdatedAt: version, revalidate: [...PUBLIC_PATHS, ["/app/creador", "layout"], ["/app/admin/parametros", "page"]] });
  return r.ok ? { ok: true, version: r.updatedAt, info: "Los creadores existentes conservan su sugerido hasta que los recalcules (abajo)." } : { error: r.error };
}

export async function saveCommissions(input: unknown, version: string | null): Promise<SaveResult> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "config.edit");
  if (denied) return { error: denied };
  const p = commissionsSchema.safeParse(input);
  if (!p.success) return invalid(p.error);
  const r = await saveConfig("commissions", p.data, s.userId, { expectedUpdatedAt: version, revalidate: [...PUBLIC_PATHS, ["/app/creador", "layout"], ["/app/artista", "layout"], ["/app/admin/parametros", "page"], ["/app/admin/panel", "page"]], legalFields: LEGAL_COMMISSION_FIELDS, legalDefaults: DEFAULT_COMMISSIONS as unknown as Record<string, unknown> });
  return r.ok ? { ok: true, version: r.updatedAt, info: r.termsBumped ? TERMS_BUMPED : undefined } : { error: r.error };
}

/** Vista previa del recálculo de todos los sugeridos con los parámetros guardados (#179). */
export async function previewRecompute(): Promise<{ ok: boolean; plan?: RecomputePlan; error?: string }> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "config.edit");
  if (denied) return { ok: false, error: denied };
  try {
    return { ok: true, plan: await planRecompute() };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "No se pudo calcular" };
  }
}

/** Lanza el recálculo en segundo plano (por lotes); el resultado queda en Actividad (#179). */
export async function startRecompute(): Promise<ActionState> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "config.edit");
  if (denied) return { error: denied };
  after(async () => {
    try {
      await runRecompute(s.userId);
    } catch (e) {
      reportError("recálculo de sugeridos", e);
    }
  });
  return { ok: true, info: "Recalculando en segundo plano. Tarda unos segundos por cada 500 creadores; el resultado queda en Actividad." };
}

/**
 * Vuelve a medir las cuentas de TikTok con Chartex y la regla vigente (16/11/2026: últimos 30 días, vídeos con canción y
 * sin publicidad) y recalcula el sugerido de cada creador. Por tandas, en orden de id, para no pasar del tiempo de una
 * petición: el panel va llamando con el cursor que devuelve hasta que `done`. Lo que falla (cuenta privada, Chartex aún
 * no la tiene…) se cuenta y se sigue.
 */
export async function remeasureTikTokBatch(cursor: string | null): Promise<{ ok: boolean; error?: string; measured?: number; failed?: { handle: string; error: string }[]; next?: string | null; done?: boolean; total?: number }> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "platform.manage");
  if (denied) return { ok: false, error: denied };
  if (cursor != null && !z.string().uuid().safeParse(cursor).success) return { ok: false, error: "Cursor no válido." };
  const admin = createAdminClient();
  const BATCH = 12;
  let q = admin.from("creator_accounts").select("id, creator_id, handle").eq("platform", "tiktok").not("handle", "is", null).order("id").limit(BATCH);
  if (cursor) q = q.gt("id", cursor);
  const [{ data: rows, error }, { count: total }] = await Promise.all([q, admin.from("creator_accounts").select("id", { count: "exact", head: true }).eq("platform", "tiktok").not("handle", "is", null)]);
  if (error) return { ok: false, error: error.message };
  const list = rows ?? [];
  const failed: { handle: string; error: string }[] = [];
  let measured = 0;
  let i = 0;
  const worker = async () => {
    while (i < list.length) {
      const r = list[i++];
      try {
        await measureAndStoreAccount(r.creator_id, "tiktok", r.handle);
        measured++;
      } catch (e) {
        failed.push({ handle: r.handle, error: scrapeErrorMessage(e) });
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(3, list.length) }, worker));
  const next = list.length ? list[list.length - 1].id : null;
  await audit(s.userId, "creator.remeasure_batch", "config", "pricing", { from: cursor, to: next, measured, failed: failed.length });
  return { ok: true, measured, failed, next, done: list.length < BATCH, total: total ?? undefined };
}
