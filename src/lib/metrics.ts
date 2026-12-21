import "server-only";
import { summarizeTikTokProfile } from "@/lib/profile-summary";
import { createAdminClient } from "@/lib/supabase/admin";
import { getPricingParams, getPricingVersion } from "@/lib/config";
import { measureProfile, normalizeHandle, profileUrl, ScrapeError } from "@/lib/scraping/apify";
import { HandleError } from "@/lib/scraping/urls";
import { audienceFactor, creatorPricing, suggestedPriceCents, type PricingParams } from "@/lib/pricing";
import { reportError } from "@/lib/db";
import { keepManualMedian } from "@/lib/manual-median";
import { importTikTokAvatar } from "@/lib/creator/avatar-import";
import { expandShortVideoUrl } from "@/lib/scraping/short-links";
import type { CreatorAccount, Platform, TablesInsert } from "@/lib/database.types";

/** Error con un mensaje listo para el creador (sin detalles internos, #125). */
export class AccountError extends Error {}

/**
 * Comprueba que el usuario no está ya vinculado a otro creador (sin distinguir mayúsculas, #32 #33) y guarda la
 * cuenta del creador en esa red, vinculada (sin código en la bio desde el 09/11/2026). Si cambia el usuario, la
 * vinculación y las cifras del anterior se reinician: el nuevo usuario no hereda nada (#110).
 */
async function saveAccount(creatorId: string, platform: Platform, handle: string, fields: Partial<TablesInsert<"creator_accounts">>, opts: { releaseManual?: boolean } = {}): Promise<CreatorAccount> {
  const admin = createAdminClient();
  const { data: taken, error: e1 } = await admin
    .from("creator_accounts")
    .select("id")
    .eq("platform", platform)
    .ilike("handle", handle.replace(/[\\%_]/g, (m) => `\\${m}`))
    .eq("link_status", "linked")
    .neq("creator_id", creatorId)
    .limit(1);
  if (e1) reportError("saveAccount: comprobar vinculadas", e1);
  if (taken?.length) throw new AccountError("Esa cuenta ya está vinculada a otro creador. Si es tuya, escríbenos desde Ayuda.");
  // La misma cuenta con otro @ (N1, 06/12/2026): el id de la red no cambia aunque se cambie el usuario.
  if (fields.external_user_id) {
    const { data: sameId, error: e2 } = await admin.from("creator_accounts").select("id").eq("platform", platform).eq("external_user_id", fields.external_user_id).eq("link_status", "linked").neq("creator_id", creatorId).limit(1);
    if (e2) reportError("saveAccount: comprobar id de la cuenta", e2);
    if (sameId?.length) throw new AccountError("Esa cuenta ya está vinculada a otro creador. Si es tuya, escríbenos desde Ayuda.");
  }

  const { data: existing, error: e3 } = await admin.from("creator_accounts").select("id, handle, link_status, external_user_id, median_views_30d, median_manual_at, verified").eq("creator_id", creatorId).eq("platform", platform).maybeSingle();
  // Sin saber qué había no se guarda: se trataría como una cuenta nueva (en revisión y sin su mediana a mano).
  if (e3) {
    reportError("saveAccount: leer la cuenta", e3, { creatorId, platform });
    throw new AccountError("No se pudo guardar la cuenta. Inténtalo de nuevo.");
  }
  // Mismo id de la red con otro @ (el creador se ha cambiado el nombre de usuario): es la misma cuenta, no otra
  // (17/12/2026: @sergiiopm21 → @sergiopm.__ quedó en revisión sin que nadie lo viera).
  const renamed = !!existing && !!fields.external_user_id && existing.external_user_id === fields.external_user_id;
  const sameHandle = existing?.handle.toLowerCase() === handle.toLowerCase() || (renamed && (existing?.link_status === "linked" || existing?.link_status === "pending"));
  // La decisión del admin manda (auditoría 15/11/2026): una cuenta rechazada no se vuelve a vincular sola, y una que está
  // en revisión sigue en revisión.
  if (existing && sameHandle && existing.link_status === "rejected") throw new AccountError("Revisamos esta cuenta y no la pudimos aceptar. Si crees que es un error, escríbenos desde Ayuda.");
  const patch: TablesInsert<"creator_accounts"> = { creator_id: creatorId, platform, handle, url: profileUrl(platform, handle), ...keepManualMedian(fields, existing, { sameAccount: sameHandle, release: opts.releaseManual }) };
  // Otro usuario: el id de autor del anterior no vale (se guarda el nuevo si se ha leído).
  if (existing && !sameHandle && !fields.external_user_id) patch.external_user_id = null;
  // Sin código en la bio (reunión del 09/11/2026): la cuenta que el creador escribe queda vinculada; las cifras las
  // lee Chartex (TikTok) o Apify (Instagram y YouTube). Un usuario nuevo empieza de cero (no hereda la vinculación ni las cifras del anterior). Un creador ya
  // aprobado que cambia de cuenta la deja en revisión: no cuenta para su precio hasta que Ritmya la vea.
  if (!existing || !sameHandle || (existing.link_status !== "linked" && existing.link_status !== "pending")) {
    const { data: cr } = await admin.from("creators").select("review_status").eq("user_id", creatorId).maybeSingle();
    // SEC-6: también si antes la desvinculó o es una red nueva (desvincular y volver a conectar otro @ se saltaba la
    // revisión). Volver a vincular el mismo @ no pasa por revisión.
    const review = cr?.review_status === "approved" && !(existing && sameHandle);
    Object.assign(patch, review
      ? { link_status: "pending", link_code: null, link_note: null, link_requested_at: new Date().toISOString(), linked_at: null }
      : { link_status: "linked", link_code: null, link_note: null, link_requested_at: null, linked_at: new Date().toISOString() });
  }
  const { data: account, error } = await admin.from("creator_accounts").upsert(patch, { onConflict: "creator_id,platform" }).select().single();
  if (error || !account) {
    reportError("saveAccount", error, { creatorId, platform });
    throw new AccountError(error?.code === "23505" ? "Esa cuenta ya está vinculada a otro creador. Si es tuya, escríbenos desde Ayuda." : "No se pudo guardar la cuenta. Inténtalo de nuevo.");
  }
  return account;
}

/**
 * Mide una cuenta (TikTok con Chartex; Instagram y YouTube con Apify), la guarda y recalcula el precio sugerido del creador.
 * Usado por el onboarding (el propio creador) y por el admin (refrescar). Una mediana puesta a mano por Ritmya se
 * conserva (manual-median.ts) salvo con `releaseManual`.
 */
export async function measureAndStoreAccount(creatorId: string, platform: Platform, rawHandle: string, opts: { releaseManual?: boolean } = {}) {
  // El enlace corto de «Compartir perfil» de TikTok (vm.tiktok.com/…) se abre aquí: lleva a tiktok.com/@usuario.
  const handle = await expandShortVideoUrl(rawHandle);
  const admin = createAdminClient();
  const params = await getPricingParams();
  const m = await measureProfile(platform, handle, params);
  const account = await saveAccount(creatorId, platform, m.handle, {
    followers: m.followers,
    videos_30d: m.videos30d,
    median_views_30d: m.medianViews,
    mean_views_30d: m.meanViews,
    measured_at: new Date().toISOString(),
    verified: m.verified,
    // Id de la cuenta en la red (N1/A7, 06/12/2026): la publicación se compara con él y no con el @, que se puede cambiar.
    // Solo se escribe si se ha leído (no se borra uno bueno por una lectura sin el campo).
    ...(m.externalUserId ? { external_user_id: m.externalUserId } : {}),
    raw: JSON.parse(JSON.stringify(m.raw)),
    // Resumen anónimo para el artista (frecuencia, engagement, temas…): se calcula aquí para no leer raw en cada página.
    profile_summary: platform === "tiktok" ? JSON.parse(JSON.stringify(summarizeTikTokProfile(m.raw, m.handle))) : null,
  }, opts);

  // El historial guarda lo leído (también con la mediana a mano, para poder compararlo) y el sugerido con el factor de audiencia del creador, como el que se le enseña (#112).
  const { data: creator } = await admin.from("creators").select("audience_country").eq("user_id", creatorId).maybeSingle();
  const suggested = suggestedPriceCents(m.medianViews, m.verified, params, audienceFactor(creator?.audience_country, params));
  const { error } = await admin.from("creator_metrics_history").insert({
    account_id: account.id,
    followers: m.followers,
    videos_30d: m.videos30d,
    median_views_30d: m.medianViews,
    mean_views_30d: m.meanViews,
    suggested_price_cents: suggested,
  });
  if (error) reportError("measureAndStoreAccount: historial", error, { account: account.id });

  await recomputeCreatorPrice(creatorId);
  // Foto de perfil desde TikTok (19/11/2026): solo si no tiene foto propia; nunca lanza (avatar-import.ts).
  if (platform === "tiktok" && m.avatarUrl) await importTikTokAvatar(creatorId, m.avatarUrl);
  return { account, summary: { ...m, medianViews: account.median_views_30d ?? m.medianViews, verified: account.verified } };
}

/** Guarda una cuenta con cifras escritas a mano: quedan como «declaradas» y no dan precio sugerido (#100). */
export async function storeManualAccount(creatorId: string, platform: Platform, handle: string, followers: number | null, medianViews: number | null) {
  const h = normalizeHandle(platform, await expandShortVideoUrl(handle));
  const account = await saveAccount(creatorId, platform, h, {
    followers,
    median_views_30d: medianViews,
    mean_views_30d: null,
    videos_30d: null,
    measured_at: new Date().toISOString(),
    verified: false,
    raw: null,
  });
  await recomputeCreatorPrice(creatorId);
  return account;
}

/**
 * Precio sugerido que da la fórmula (sin el valor manual del admin): solo con cuentas vinculadas y medidas
 * automáticamente (creatorPricing, la misma función que usan el asistente y Mi cuenta, #32 #100 #112).
 */
export function computeSuggested(accounts: CreatorAccount[], audienceCountry: string | null | undefined, params: PricingParams): { computed: number | null; factor: number; verified: boolean } {
  // Solo las cuentas vinculadas: las que están en revisión o rechazadas no suben (ni bajan) su precio.
  const p = creatorPricing(accounts.filter((a) => a.link_status === "linked"), audienceCountry, params);
  return { computed: p.confirmed?.cents ?? null, factor: p.factor, verified: !!p.confirmed };
}

/**
 * Recalcula el precio sugerido. No toca el precio fijado por el creador. Si el admin fijó un sugerido a mano
 * (suggested_override_cents), ese es el que se usa; el calculado se guarda aparte, con la versión de los
 * parámetros con que se calculó (#166, #179).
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

/** El fallo es nuestro (medidor sin configurar, sin créditos, caído o aún dando de alta la cuenta), no del perfil. */
export function scrapeFailedOnOurSide(e: unknown): boolean {
  if (e instanceof AccountError || e instanceof HandleError) return false;
  if (e instanceof ScrapeError) return e.code === "no_token" || e.code === "actor_failed" || e.code === "pending";
  return true;
}

export function scrapeErrorMessage(e: unknown): string {
  if (e instanceof AccountError || e instanceof HandleError) return e.message;
  if (e instanceof ScrapeError) {
    switch (e.code) {
      case "no_token":
        return "La lectura automática no está configurada todavía. Introduce tus cifras a mano.";
      case "bad_handle":
      case "unsupported":
        return e.message;
      case "pending":
        return "Estamos dando de alta tu cuenta en nuestro medidor. Vuelve a intentarlo en una hora.";
      case "no_data":
        return "No hemos encontrado vídeos públicos en ese perfil. Comprueba el usuario o introduce tus cifras a mano.";
      default:
        reportError("scraping", e);
        return "No hemos podido leer el perfil ahora mismo. Inténtalo de nuevo más tarde o introduce tus cifras a mano.";
    }
  }
  reportError("scraping: error inesperado", e);
  return "No hemos podido leer el perfil ahora mismo. Inténtalo de nuevo más tarde o introduce tus cifras a mano.";
}
