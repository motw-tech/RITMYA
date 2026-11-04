import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { getPricingParams, getPricingVersion } from "@/lib/config";
import { measureProfile, ScrapeError } from "@/lib/scraping/apify";
import { audienceFactor, suggestedPriceCents, type PricingParams } from "@/lib/pricing";
import { primaryAccount } from "@/lib/creators";
import type { CreatorAccount, Platform } from "@/lib/database.types";

/**
 * Mide una cuenta con Apify, la guarda y recalcula el precio sugerido del creador.
 * Usado por el onboarding (el propio creador) y por el admin (refrescar).
 */
export async function measureAndStoreAccount(creatorId: string, platform: Platform, handle: string) {
  const admin = createAdminClient();
  const params = await getPricingParams();
  const m = await measureProfile(platform, handle);

  const { data: account, error } = await admin
    .from("creator_accounts")
    .upsert(
      {
        creator_id: creatorId,
        platform,
        handle: m.handle,
        url: m.url,
        followers: m.followers,
        videos_30d: m.videos30d,
        median_views_30d: m.medianViews,
        mean_views_30d: m.meanViews,
        measured_at: new Date().toISOString(),
        verified: m.verified,
        raw: JSON.parse(JSON.stringify(m.raw)),
      },
      { onConflict: "creator_id,platform" },
    )
    .select()
    .single();
  if (error || !account) throw new Error(error?.message || "No se pudo guardar la cuenta");

  const suggested = suggestedPriceCents(m.medianViews, m.verified, params);
  await admin.from("creator_metrics_history").insert({
    account_id: account.id,
    followers: m.followers,
    videos_30d: m.videos30d,
    median_views_30d: m.medianViews,
    mean_views_30d: m.meanViews,
    suggested_price_cents: suggested,
  });

  await recomputeCreatorPrice(creatorId);
  return { account, summary: m };
}

/** Guarda una cuenta con cifras introducidas a mano (sin verificar). */
export async function storeManualAccount(creatorId: string, platform: Platform, handle: string, followers: number | null, medianViews: number | null) {
  const admin = createAdminClient();
  const { normalizeHandle, profileUrl } = await import("@/lib/scraping/apify");
  const h = normalizeHandle(platform, handle);
  const { data: account, error } = await admin
    .from("creator_accounts")
    .upsert(
      {
        creator_id: creatorId,
        platform,
        handle: h,
        url: profileUrl(platform, h),
        followers,
        median_views_30d: medianViews,
        mean_views_30d: null,
        videos_30d: null,
        measured_at: new Date().toISOString(),
        verified: false,
        raw: null,
      },
      { onConflict: "creator_id,platform" },
    )
    .select()
    .single();
  if (error || !account) throw new Error(error?.message || "No se pudo guardar la cuenta");
  await recomputeCreatorPrice(creatorId);
  return account;
}

/** Precio sugerido que da la fórmula con la cuenta principal y la audiencia (sin el valor manual del admin). */
export function computeSuggested(accounts: CreatorAccount[], audienceCountry: string | null | undefined, params: PricingParams): { computed: number | null; factor: number; verified: boolean } {
  const main = primaryAccount(accounts);
  const factor = audienceFactor(audienceCountry, params);
  const suggested = main ? suggestedPriceCents(main.median_views_30d ?? 0, main.verified, params, factor) : null;
  // Si no hay verificado pero sí manual, sugerimos igualmente pero el perfil queda "sin verificar".
  const fallback = !suggested && main?.median_views_30d ? suggestedPriceCents(main.median_views_30d, true, params, factor) : null;
  return { computed: suggested ?? fallback, factor, verified: !!main?.verified };
}

/**
 * Recalcula el precio sugerido a partir de la cuenta principal. No toca el precio fijado por el creador.
 * Si el admin fijó un sugerido a mano (suggested_override_cents), ese es el que se usa; el calculado se guarda
 * aparte, con la versión de los parámetros con que se calculó (#166, #179).
 */
export async function recomputeCreatorPrice(creatorId: string) {
  const admin = createAdminClient();
  const [params, version] = await Promise.all([getPricingParams(), getPricingVersion()]);
  const [{ data: accounts, error: e1 }, { data: creator, error: e2 }] = await Promise.all([
    admin.from("creator_accounts").select("*").eq("creator_id", creatorId),
    admin.from("creators").select("audience_country, suggested_override_cents").eq("user_id", creatorId).maybeSingle(),
  ]);
  if (e1 || e2) throw new Error(`No se pudo recalcular el precio sugerido: ${(e1 ?? e2)?.message}`);
  const { computed, factor, verified } = computeSuggested(accounts ?? [], creator?.audience_country, params);
  const effective = creator?.suggested_override_cents ?? computed;
  const { error } = await admin
    .from("creators")
    .update({ suggested_price_cents: effective, suggested_computed_cents: computed, suggested_pricing_at: version, metrics_verified: verified, audience_factor: factor })
    .eq("user_id", creatorId);
  if (error) throw new Error(`No se pudo guardar el precio sugerido: ${error.message}`);
  return effective;
}

export function scrapeErrorMessage(e: unknown): string {
  if (e instanceof ScrapeError) {
    switch (e.code) {
      case "no_token":
        return "La lectura automática no está configurada todavía. Introduce tus cifras a mano.";
      case "bad_handle":
        return "Ese nombre de usuario no parece válido.";
      case "no_data":
        return "No hemos encontrado vídeos públicos en ese perfil. Comprueba el usuario o introduce tus cifras a mano.";
      default:
        return "No hemos podido leer el perfil ahora mismo. Inténtalo de nuevo o introduce tus cifras a mano.";
    }
  }
  return "Error inesperado al leer el perfil.";
}
