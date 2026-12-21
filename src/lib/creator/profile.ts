import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { getPricingParams } from "@/lib/config";
import { adminRecipients, contactNotificationMail, creatorApprovedMail, creatorSubmittedMail, sendEmail } from "@/lib/email";
import { getCampaignFlow } from "@/lib/campaign-settings";
import { creatorPricing } from "@/lib/pricing";
import { logActivity, reportError } from "@/lib/db";
import type { ReviewStatus } from "@/lib/database.types";
import { audienceSchema, favoriteArtistsSchema, firstIssue, languageSchema, nichesSchema, priceEurSchema } from "@/lib/creator/validation";
import { isRejectedFinal, notifyLater, REJECTED_TEXT, toUserError } from "@/lib/creator/server";
import { fail, ok, type ActionResult } from "@/lib/creator/result";
import { minimumStatusFor } from "@/lib/creator-minimum";
import { canSubmitProfile, minimumSubmitError } from "@/lib/creator/minimum";
import { eurToCents, formatEurInput } from "@/lib/money-input";

/**
 * Perfil y precio del creador en una sola escritura (#115): se valida todo (listas cerradas y precio dentro de los
 * límites calculados con la misma función que la pantalla, #112) antes de tocar nada. La usan el último paso del
 * onboarding y Mi cuenta.
 *
 * Estado de revisión (#29): solo pasa a "pending" desde "incomplete" (onboarding) o "rejected" con cambios pedidos
 * (reenvío). Un perfil aprobado sigue aprobado; uno suspendido o rechazado definitivamente (rejected_final, D1-1) no
 * cambia ni avisa a nadie (las acciones ya lo bloquean antes).
 */
export async function saveProfileAndPrice(
  s: { userId: string; email: string; profile: { full_name: string | null } },
  input: { niches?: string[]; favorite_artists?: string[]; content_language?: string; audience_country?: string; price_eur: number; requested_eur?: number | null },
  opts: { onboarding?: boolean; resubmit?: boolean } = {},
): Promise<ActionResult<{ submitted: boolean }>> {
  const parsed = {
    niches: input.niches !== undefined ? nichesSchema.safeParse(input.niches) : null,
    favorite_artists: input.favorite_artists !== undefined ? favoriteArtistsSchema.safeParse(input.favorite_artists) : null,
    content_language: input.content_language !== undefined ? languageSchema.safeParse(input.content_language) : null,
    // Opcional (AD6: ya no se pregunta en el alta); sin ella se deja la que tuviera.
    audience_country: input.audience_country !== undefined ? audienceSchema.safeParse(input.audience_country) : null,
    price: priceEurSchema.safeParse(input.price_eur),
  };
  for (const [field, r] of Object.entries(parsed)) {
    if (r && !r.success) return fail(firstIssue(r.error).error, field === "price" ? "price" : field);
  }
  const givenAudience = parsed.audience_country?.success ? parsed.audience_country.data : null;
  const price = parsed.price.success ? parsed.price.data : 0;

  const admin = createAdminClient();
  const [params, { data: creator, error: e1 }, { data: accounts }] = await Promise.all([
    getPricingParams(),
    admin.from("creators").select("review_status, rejected_final, display_name, suggested_override_cents, audience_country, admin_invited, fixed_price_cents, signup_code, price_cents").eq("user_id", s.userId).maybeSingle(),
    admin.from("creator_accounts").select("platform, median_views_30d, verified, link_status").eq("creator_id", s.userId).neq("link_status", "unlinked"),
  ]);
  if (e1 || !creator) return fail(toUserError(e1, "saveProfileAndPrice: leer"));
  if (creator.review_status === "suspended") return fail("Tu perfil está suspendido. Escríbenos desde Ayuda.");
  if (isRejectedFinal(creator)) return fail(REJECTED_TEXT);
  const audience = givenAudience ?? creator.audience_country ?? "ES";

  const pricing = creatorPricing(accounts ?? [], audience, params, creator.suggested_override_cents);
  const { min, max } = pricing.bounds;
  // Bloque 6a: si lo invitó Ritmya, no le frena el mínimo. Auditoría final (21/12/2026): su precio de colaboración de
  // contenido (fixed_price_cents) ya no es su precio en campañas, y el precio que puso Ritmya al darlo de alta se
  // conserva; si no puso ninguno, el suyo pasa por los mismos límites que el de cualquiera.
  const fixed = creator.fixed_price_cents;
  const invited = creator.admin_invited && opts.onboarding;
  const adminPrice = invited ? creator.price_cents : null;
  // Alta con código (RitmyaMacro / RitmyaMusica): dice cuánto cobra por vídeo y Ritmya lo valida al revisarlo.
  let requestedCents: number | null = null;
  if (creator.signup_code && opts.onboarding) {
    const r = input.requested_eur;
    if (r == null || !Number.isFinite(r) || r < 1 || r > 100_000) return fail("Escribe cuánto cobras por vídeo (en euros).", "requested");
    requestedCents = Math.round(r * 100);
  }
  if (adminPrice == null && (price < min || price > max)) {
    const basis = pricing.manual ? "según el precio sugerido que ha fijado Ritmya" : pricing.confirmed ? "según las views de tu cuenta vinculada" : pricing.estimated ? "según las views que hemos medido" : "mientras no tengamos tus views medidas";
    // Al creador solo se le dice el mínimo, nunca el tope (16/11/2026).
    return fail(price < min ? `Tu precio no puede bajar de ${min} € (${basis}).` : `Ese precio es más alto de lo que te podemos poner ${basis}: prueba con uno más bajo.`, "price");
  }

  const from: ReviewStatus = creator.review_status;
  // Invitado por Ritmya: al terminar el alta queda aprobado, sin revisión (bloque 6a).
  const next: ReviewStatus = from === "incomplete" && opts.onboarding ? (invited ? "approved" : "pending") : from === "rejected" && (opts.resubmit || opts.onboarding) ? "pending" : from;
  // Mínimo para entrar (TikTok, creator_minimum_status en la base de datos). Sin llegar se puede enviar igualmente y
  // queda marcado para que lo revise el admin (AD5 de la auditoría de Joan). Sin cifras leídas es una espera, no un
  // rechazo: no se envía todavía.
  let belowMinimum = false;
  if (next === "pending" && from !== "pending") {
    let minimum;
    try {
      minimum = await minimumStatusFor(s.userId);
    } catch (e) {
      return fail(toUserError(e, "saveProfileAndPrice: mínimo"));
    }
    if (!canSubmitProfile(minimum.status)) return fail(minimumSubmitError(minimum), "minimum");
    belowMinimum = minimum.status === "below";
  }
  const patch = {
    ...(parsed.niches?.success ? { niches: parsed.niches.data } : {}),
    ...(parsed.favorite_artists?.success ? { favorite_artists: parsed.favorite_artists.data } : {}),
    ...(parsed.content_language?.success ? { content_language: parsed.content_language.data } : {}),
    ...(givenAudience ? { audience_country: givenAudience } : {}),
    price_cents: adminPrice ?? eurToCents(price),
    ...(requestedCents != null ? { requested_price_cents: requestedCents } : {}),
    // El sugerido manual del admin no se pisa al guardar el perfil (#430); el calculado va aparte.
    suggested_price_cents: pricing.manual ?? pricing.confirmed?.cents ?? null,
    suggested_computed_cents: pricing.confirmed?.cents ?? null,
    metrics_verified: !!pricing.confirmed,
    audience_factor: pricing.factor,
    review_status: next,
    ...(opts.onboarding ? { onboarding_step: 5 } : {}),
  };
  // Condicionado al estado leído: si el equipo lo cambió entre medias (p. ej. lo suspendió), no se pisa.
  const { data: rows, error } = await admin.from("creators").update(patch).eq("user_id", s.userId).eq("review_status", from).select("user_id");
  if (error) return fail(toUserError(error, "saveProfileAndPrice"));
  if (!rows?.length) return fail("Tu perfil acaba de cambiar de estado. Recarga la página.");

  const submitted = next === "pending" && from !== "pending";
  if (submitted) {
    // La marca interna (creator_private, solo admin): se pone o se quita en cada envío.
    const { error: markError } = await admin.from("creator_private").upsert({ user_id: s.userId, below_minimum_at: belowMinimum ? new Date().toISOString() : null }, { onConflict: "user_id" });
    if (markError) reportError("saveProfileAndPrice: marca sin mínimo", markError, { creator: s.userId });
  }
  if (submitted) {
    // Primera vez que envía el perfil (o lo reenvía tras cambios): confirmación al creador y aviso al equipo.
    const name = s.profile.full_name ?? creator.display_name ?? "creador";
    await logActivity(s.userId, from === "rejected" ? "creator.resubmit" : "creator.submitted", "creator", s.userId, belowMinimum ? { below_minimum: true } : null);
    notifyLater("perfil enviado a revisión", async () => {
      await sendEmail(creatorSubmittedMail(s.email, name));
      const admins = await adminRecipients();
      if (admins.length) await sendEmail(contactNotificationMail(admins, { name, email: s.email, kind: "creador para aprobar", message: `${name} ha ${from === "rejected" ? "reenviado" : "enviado"} su perfil (${requestedCents != null ? `pide ${formatEurInput(requestedCents / 100)} €/vídeo` : `${formatEurInput(price)} €/vídeo`}).${belowMinimum ? " No llega al mínimo para entrar: revisa su cuenta a mano." : ""} Revísalo en Admin → Bandeja.` }, `/app/admin/creadores/${s.userId}`));
    });
  }
  if (invited && from === "incomplete" && next === "approved") {
    // Alta terminada de alguien que invitó Ritmya: ya está dentro. Se le dice a él y al equipo (sin revisión pendiente).
    const name = s.profile.full_name ?? creator.display_name ?? "creador";
    await logActivity(s.userId, "creator.onboarded_by_invite", "creator", s.userId, fixed != null ? { fixed_price_cents: fixed } : null);
    notifyLater("alta de invitado terminada", async () => {
      await sendEmail(creatorApprovedMail(s.email, name, (await getCampaignFlow()).pay_on));
      const admins = await adminRecipients();
      if (admins.length) await sendEmail(contactNotificationMail(admins, { name, email: s.email, kind: "creador invitado por Ritmya", message: `${name} ha terminado el alta y ya está aprobado (lo invitó Ritmya${fixed != null ? `, precio de colaboración ${formatEurInput(fixed / 100)} €/vídeo` : ""}).` }, `/app/admin/creadores/${s.userId}`));
    });
  }
  return ok({ submitted });
}
