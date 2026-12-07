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
  const { data: accounts, error } = await admin
    .from("creator_accounts")
    .select("creator_id, platform, handle, measured_at")
    .eq("link_status", "linked")
    .not("raw", "is", null)
    .lt("measured_at", before)
    .order("measured_at", { ascending: true })
    .limit(max * 3);
  if (error) throw new Error(`cifras: leer cuentas: ${error.message}`);
  const ids = [...new Set((accounts ?? []).map((a) => a.creator_id))];
  const approved = new Set<string>();
  if (ids.length) {
    const { data: creators, error: crError } = await admin.from("creators").select("user_id").in("user_id", ids).eq("review_status", "approved");
    if (crError) throw new Error(`cifras: leer creadores: ${crError.message}`);
    for (const c of creators ?? []) approved.add(c.user_id);
  }
  let refreshed = 0;
  let failed = 0;
  let skipped = 0;
  for (const a of accounts ?? []) {
    if (refreshed + failed >= max || Date.now() > deadline) break;
    if (!approved.has(a.creator_id) || !scrapingEnabled(a.platform)) {
      skipped++;
      continue;
    }
    try {
      await measureAndStoreAccount(a.creator_id, a.platform, a.handle);
      refreshed++;
    } catch (e) {
      failed++;
      reportError("cifras: volver a leer la cuenta", e, { creator: a.creator_id, platform: a.platform });
    }
  }
  // Una cuenta que no se puede leer (privada, borrada, TikTok sin responder) no es un fallo de la tarea: no cuenta en
  // `errors` (avisaría cada día), queda en `stats_failed` y se reintenta en la siguiente pasada.
  return { stats_refreshed: refreshed, stats_skipped: skipped, stats_failed: failed };
}
