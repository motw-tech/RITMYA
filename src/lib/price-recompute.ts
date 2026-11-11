import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { getPricingParams, getPricingVersion } from "@/lib/config";
import { computeSuggested } from "@/lib/metrics";
import { creatorPriceBounds, type PricingParams } from "@/lib/pricing";
import { logActivity } from "@/lib/db";
import type { CreatorAccount } from "@/lib/database.types";

/**
 * Recalcular los precios sugeridos de todos los creadores con los parámetros vigentes (#179): primero una vista
 * previa del impacto y después la ejecución por lotes (en segundo plano), guardando con qué versión de los
 * parámetros se calculó cada sugerido.
 */

const BATCH = 500;

type Row = { user_id: string; display_name: string | null; audience_country: string; price_cents: number | null; suggested_price_cents: number | null; suggested_computed_cents: number | null; suggested_override_cents: number | null; suggested_pricing_at: string | null };

async function* batches(): AsyncGenerator<{ creators: Row[]; accounts: Map<string, CreatorAccount[]> }> {
  const admin = createAdminClient();
  for (let from = 0; ; from += BATCH) {
    const { data, error } = await admin
      .from("creators")
      .select("user_id, display_name, audience_country, price_cents, suggested_price_cents, suggested_computed_cents, suggested_override_cents, suggested_pricing_at")
      .order("user_id")
      .range(from, from + BATCH - 1);
    if (error) throw new Error(`No se pudieron leer los creadores: ${error.message}`);
    if (!data?.length) return;
    const { data: accs, error: e2 } = await admin.from("creator_accounts").select("*").in("creator_id", data.map((c) => c.user_id));
    if (e2) throw new Error(`No se pudieron leer las cuentas: ${e2.message}`);
    const accounts = new Map<string, CreatorAccount[]>();
    for (const a of accs ?? []) accounts.set(a.creator_id, [...(accounts.get(a.creator_id) ?? []), a]);
    yield { creators: data as Row[], accounts };
    if (data.length < BATCH) return;
  }
}

export interface RecomputePlan {
  total: number;
  /** Creadores cuyo sugerido calculado cambia. */
  changed: number;
  /** De ellos, los que tienen un sugerido manual (no cambia lo que ven). */
  changedButManual: number;
  /** Creadores cuyo precio fijado queda fuera de los nuevos límites (creator_min_pct / creator_max_pct). */
  outOfBounds: number;
  /** Calculados con una versión anterior de los parámetros (o sin versión). */
  outdated: number;
  sample: { id: string; name: string; from: number | null; to: number | null; manual: boolean }[];
  version: string | null;
}

function evaluate(c: Row, accounts: CreatorAccount[], params: PricingParams) {
  const { computed } = computeSuggested(accounts, c.audience_country, params);
  const effective = c.suggested_override_cents ?? computed;
  const bounds = effective ? creatorPriceBounds(effective, params) : null;
  const out = !!(bounds && c.price_cents != null && (c.price_cents < bounds.minCents || c.price_cents > bounds.maxCents));
  return { computed, effective, out };
}

export async function planRecompute(): Promise<RecomputePlan> {
  const [params, version] = await Promise.all([getPricingParams(), getPricingVersion()]);
  const plan: RecomputePlan = { total: 0, changed: 0, changedButManual: 0, outOfBounds: 0, outdated: 0, sample: [], version };
  for await (const { creators, accounts } of batches()) {
    for (const c of creators) {
      plan.total++;
      const { computed, out } = evaluate(c, accounts.get(c.user_id) ?? [], params);
      if (out) plan.outOfBounds++;
      if (!c.suggested_pricing_at || (version && c.suggested_pricing_at < version)) plan.outdated++;
      if (computed !== c.suggested_computed_cents) {
        plan.changed++;
        if (c.suggested_override_cents != null) plan.changedButManual++;
        if (plan.sample.length < 12) plan.sample.push({ id: c.user_id, name: c.display_name || "(sin nombre)", from: c.suggested_computed_cents, to: computed, manual: c.suggested_override_cents != null });
      }
    }
  }
  return plan;
}

/** Recalcula todos (por lotes). Pensado para ejecutarse con after(): registra el inicio y el resultado. */
export async function runRecompute(actorId: string): Promise<{ updated: number; total: number }> {
  const admin = createAdminClient();
  const [params, version] = await Promise.all([getPricingParams(), getPricingVersion()]);
  await logActivity(actorId, "config.recompute_started", "config", "pricing", { version });
  let updated = 0;
  let total = 0;
  try {
    for await (const { creators, accounts } of batches()) {
      for (const c of creators) {
        total++;
        const { computed, effective } = evaluate(c, accounts.get(c.user_id) ?? [], params);
        // Desde el 09/11 el creador no fija su precio: el del perfil es siempre el de referencia, así que sigue al
        // sugerido (11/11/2026: mínimo de 10 € y sin redondear a 5 €). Sin sugerido, se deja el que tenía.
        const price = effective ?? c.price_cents;
        if (computed === c.suggested_computed_cents && effective === c.suggested_price_cents && price === c.price_cents && c.suggested_pricing_at === version) continue;
        const { error } = await admin.from("creators").update({ suggested_computed_cents: computed, suggested_price_cents: effective, price_cents: price, suggested_pricing_at: version }).eq("user_id", c.user_id);
        if (error) throw new Error(`Creador ${c.user_id}: ${error.message}`);
        updated++;
      }
    }
    await logActivity(actorId, "config.recompute_done", "config", "pricing", { version, total, updated });
  } catch (e) {
    await logActivity(actorId, "config.recompute_failed", "config", "pricing", { version, total, updated, error: e instanceof Error ? e.message : String(e) });
    throw e;
  }
  return { updated, total };
}
