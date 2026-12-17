import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCampaignFlow } from "@/lib/campaign-settings";
import { staleStatsBefore } from "@/lib/creator-stats";
import { measureAndStoreAccount } from "@/lib/metrics";
import { scrapingEnabled } from "@/lib/scraping/apify";
import { reportError } from "@/lib/db";

/**
 * Tarea diaria «cifras» (C4 de la auditoría de Joan, 06/12/2026): vuelve a leer las cuentas vinculadas de los creadores
 * aprobados cuyas cifras tienen más de stats_refresh_days días (7), empezando por las más antiguas, y recalcula su
 * precio (measureAndStoreAccount). Las cuentas con cifras escritas a mano (sin lectura guardada) no se tocan. Como
 * mucho `max` cuentas por pasada y hasta `deadline`: lo que falte sale al día siguiente.
 */
export async function refreshStaleCreatorStats(opts: { deadline?: number; max?: number } = {}) {
  const max = opts.max ?? 40;
  const deadline = opts.deadline ?? Date.now() + 240_000;
  const admin = createAdminClient();
  const flow = await getCampaignFlow();
  const before = staleStatsBefore(flow.stats_refresh_days);
  const platforms = (["tiktok", "instagram", "youtube"] as const).filter((p) => scrapingEnabled(p));
  if (!platforms.length) return { stats_refreshed: 0, stats_skipped: 0, stats_failed: 0 };
  // Una cuenta que falla no se vuelve a intentar hasta pasados STATS_RETRY_DAYS (PERF-01 de Codex): si no, las mismas
  // cuentas imposibles de leer ocupaban cada día los primeros puestos y las demás no llegaban nunca.
  const retryBefore = new Date(Date.now() - STATS_RETRY_DAYS * 86_400_000).toISOString();
  let refreshed = 0;
  let failed = 0;
  let skipped = 0;
  // Por páginas, de las más antiguas a las más recientes (PERF-01): antes se leían 120 y se filtraba después, así que con
  // 120 cuentas de creadores sin aprobar delante, las aprobadas no llegaban.
  for (let from = 0; refreshed + failed < max && Date.now() < deadline; from += STATS_PAGE) {
    const { data: accounts, error } = await admin
      .from("creator_accounts")
      .select("id, creator_id, platform, handle, measured_at")
      .eq("link_status", "linked")
      .in("platform", platforms)
      .not("raw", "is", null)
      .lt("measured_at", before)
      .or(`stats_tried_at.is.null,stats_tried_at.lt.${retryBefore}`)
      .order("measured_at", { ascending: true })
      .order("id", { ascending: true })
      .range(from, from + STATS_PAGE - 1);
    if (error) throw new Error(`cifras: leer cuentas: ${error.message}`);
    if (!accounts?.length) break;
    const ids = [...new Set(accounts.map((a) => a.creator_id))];
    const { data: creators, error: crError } = await admin.from("creators").select("user_id").in("user_id", ids).eq("review_status", "approved");
    if (crError) throw new Error(`cifras: leer creadores: ${crError.message}`);
    const approved = new Set((creators ?? []).map((c) => c.user_id));
    for (const a of accounts) {
      if (refreshed + failed >= max || Date.now() > deadline) break;
      if (!approved.has(a.creator_id)) {
        skipped++;
        continue;
      }
      try {
        await measureAndStoreAccount(a.creator_id, a.platform, a.handle);
        refreshed++;
      } catch (e) {
        failed++;
        reportError("cifras: volver a leer la cuenta", e, { creator: a.creator_id, platform: a.platform });
        const { error: triedError } = await admin.from("creator_accounts").update({ stats_tried_at: new Date().toISOString() }).eq("id", a.id);
        if (triedError) reportError("cifras: stats_tried_at", triedError, { account: a.id });
      }
    }
    if (accounts.length < STATS_PAGE) break;
  }
  // Una cuenta que no se puede leer (privada, borrada, TikTok sin responder) no es un fallo de la tarea: no cuenta en
  // `errors` (avisaría cada día), queda en `stats_failed` y se reintenta pasados STATS_RETRY_DAYS.
  return { stats_refreshed: refreshed, stats_skipped: skipped, stats_failed: failed };
}

/** Cuentas por página al buscar las que tocan. */
const STATS_PAGE = 200;
/** Días hasta volver a intentar una cuenta cuya lectura falló. */
const STATS_RETRY_DAYS = 3;
