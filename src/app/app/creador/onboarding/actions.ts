"use server";
import { birthDateError, missingDemographics } from "@/lib/creator/demographics";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { logActivity, reportError } from "@/lib/db";
import { measureAndStoreAccount, recomputeCreatorPrice, scrapeErrorMessage, scrapeFailedOnOurSide, storeManualAccount } from "@/lib/metrics";
import { platformSchema } from "@/lib/platforms";
import type { CreatorAccount } from "@/lib/database.types";
import { basicsSchema, firstIssue, nicheSchema } from "@/lib/creator/validation";
import { saveProfileAndPrice } from "@/lib/creator/profile";
import { countMeasure, measureRoom, toUserError } from "@/lib/creator/server";
import { fail, ok, type ActionResult } from "@/lib/creator/result";
import { getTermsVersion } from "@/lib/terms";
import { requireOnboardingCreator } from "./gate";

/*
 * Asistente de alta del creador. Solo funciona mientras el perfil está incompleto (#110): una vez enviado, el perfil
 * se edita desde Mi cuenta y las cuentas desde Cuentas vinculadas. Todas las escrituras van con la service role.
 */

const DONE = "Tu perfil ya está enviado. Puedes cambiarlo desde Cuenta.";

/** ¿Sigue el creador en el asistente? Devuelve el paso guardado o un error. */
async function onboardingState(userId: string): Promise<{ step: number } | { error: string }> {
  const { data, error } = await createAdminClient().from("creators").select("review_status, onboarding_step").eq("user_id", userId).maybeSingle();
  if (error || !data) return { error: toUserError(error, "onboarding: estado", "No encontramos tu ficha de creador. Recarga la página.") };
  if (data.review_status !== "incomplete") return { error: DONE };
  return { step: data.onboarding_step };
}

/** Avanza el paso guardado sin retroceder nunca (#110). */
async function advanceTo(userId: string, step: number): Promise<string | null> {
  const { error } = await createAdminClient().from("creators").update({ onboarding_step: step }).eq("user_id", userId).lt("onboarding_step", step);
  return error ? toUserError(error, "onboarding: paso") : null;
}

/**
 * Paso 1. Ciudad, fecha de nacimiento y género (reunión del 13/11/2026): la fecha sustituye a la casilla de los 18 años
 * (basicsSchema exige 18 o más). `terms`: casilla de los términos y la política de privacidad, obligatoria si aún no los ha aceptado (alta con
 * Apple, Google o Discord; ver gate.ts). Se guarda igual que acceptTerms (fecha, versión y registro de actividad).
 */
export async function saveBasics(input: { display_name: string; country: string; fiscal_kind: string; city: string; birth_date: string; gender: string; terms?: boolean }): Promise<ActionResult> {
  const { session: s, termsPending } = await requireOnboardingCreator();
  if (termsPending && input.terms !== true) return fail("Tienes que aceptar los términos y la política de privacidad para continuar.");
  const p = basicsSchema.safeParse({ display_name: input.display_name, country: input.country, fiscal_kind: input.fiscal_kind, city: input.city, birth_date: input.birth_date, gender: input.gender });
  if (!p.success) {
    const i = firstIssue(p.error);
    return fail(i.error, i.field);
  }
  const st = await onboardingState(s.userId);
  if ("error" in st) return fail(st.error);
  const admin = createAdminClient();
  // Tipo fiscal dentro de creators.fiscal (sin pisar lo demás): marca quién necesita factura. Los datos (NIF, IBAN…)
  // se piden al retirar dinero, no para apuntarse a campañas (reunión del 07/11/2026).
  const { data: cur, error: readErr } = await admin.from("creators").select("fiscal").eq("user_id", s.userId).maybeSingle();
  if (readErr) return fail(toUserError(readErr, "onboarding: fiscal"));
  const kind = p.data.fiscal_kind;
  const fiscal = { ...((cur?.fiscal as Record<string, unknown> | null) ?? {}), kind, is_company: kind === "empresa", vat_registered: kind !== "particular" };
  const { error } = await admin.from("creators").update({ display_name: p.data.display_name, fiscal, city: p.data.city, birth_date: p.data.birth_date, gender: p.data.gender }).eq("user_id", s.userId);
  if (error) return fail(toUserError(error, "onboarding: nombre"));
  // El nombre de creador no sustituye al nombre real del registro (profiles.full_name): solo lo rellena si faltaba.
  const { error: e2 } = await admin.from("profiles").update({ country: p.data.country, ...(s.profile.full_name ? {} : { full_name: p.data.display_name }) }).eq("id", s.userId);
  if (e2) return fail(toUserError(e2, "onboarding: país"));
  // Mayoría de edad comprobada con la fecha de nacimiento (antes, una casilla): el mismo registro de actividad.
  await logActivity(s.userId, "auth.age_confirmed", "profile", s.userId, { source: "onboarding", via: "birth_date" });
  if (input.terms === true && !s.viewingAs) {
    const version = await getTermsVersion();
    if (!version) return fail("No se ha podido guardar. Vuelve a intentarlo.");
    const { error: e4 } = await admin.from("profiles").update({ terms_accepted_at: new Date().toISOString(), terms_version: version }).eq("id", s.userId);
    if (e4) return fail("No se ha podido guardar. Vuelve a intentarlo.");
    await logActivity(s.userId, "auth.terms_accepted", "profile", s.userId, { version, source: "onboarding" });
  }
  const e3 = await advanceTo(s.userId, 2);
  return e3 ? fail(e3) : ok();
}

/** Mide una cuenta con Apify (máximo 5 mediciones al día, #39). El resultado es orientativo hasta vincularla (#32). */
export async function measureAccount(input: { platform: string; handle: string }): Promise<ActionResult<{ account: CreatorAccount }>> {
  const s = await requireRole("creator");
  const p = z.object({ platform: platformSchema, handle: z.string().trim().min(1, "Escribe tu usuario.").max(200) }).safeParse(input);
  if (!p.success) return fail(p.error.issues[0]?.message ?? "Indica la red y tu usuario.", "handle");
  const st = await onboardingState(s.userId);
  if ("error" in st) return fail(st.error);
  if (!(await measureRoom(s.userId))) return fail("Has leído muchos perfiles hoy. Vuelve a intentarlo mañana.");
  try {
    const { account } = await measureAndStoreAccount(s.userId, p.data.platform, p.data.handle);
    await countMeasure(s.userId);
    // La lectura a mano cuenta para el límite de relecturas aunque luego se desvincule (revisión final, C4).
    const { error: readError } = await createAdminClient().from("creator_accounts").update({ manual_read_at: new Date().toISOString() }).eq("id", account.id);
    if (readError) reportError("measureAccount: lectura a mano", readError, { account: account.id });
    return ok({ account });
  } catch (e) {
    if (!scrapeFailedOnOurSide(e)) await countMeasure(s.userId);
    return fail(scrapeErrorMessage(e), "handle");
  }
}

/**
 * Cuenta con cifras escritas a mano: quedan como «declaradas» (solo referencia para el equipo) y no dan precio
 * sugerido (#100). Si las cifras no son coherentes, se avisa.
 */
export async function saveManualAccount(input: { platform: string; handle: string; followers: number | null; median_views: number | null }): Promise<ActionResult<{ account: CreatorAccount; warning?: string }>> {
  const s = await requireRole("creator");
  // Sin cifras a mano cuando se puede leer la cuenta (11/11/2026): solo en desarrollo sin Apify.
  const { scrapingEnabled } = await import("@/lib/scraping/apify");
  if (scrapingEnabled()) return fail("Escribe tu usuario y pulsa «Leer y añadir»: leemos tus cifras de TikTok.", "handle");
  const p = z
    .object({
      platform: platformSchema,
      handle: z.string().trim().min(1, "Escribe tu usuario.").max(200),
      followers: z.number().int().min(0, "Los seguidores no pueden ser negativos.").max(1_000_000_000, "Revisa los seguidores.").nullable(),
      median_views: z.number().int().min(0, "Las views no pueden ser negativas.").max(1_000_000_000, "Revisa las views.").nullable(),
    })
    .safeParse(input);
  if (!p.success) {
    const i = firstIssue(p.error);
    return fail(i.error, i.field);
  }
  const st = await onboardingState(s.userId);
  if ("error" in st) return fail(st.error);
  try {
    const account = await storeManualAccount(s.userId, p.data.platform, p.data.handle, p.data.followers, p.data.median_views);
    const { followers, median_views } = p.data;
    const warning = followers != null && median_views != null && followers > 0 && median_views > followers * 10 ? "Tus views habituales son más de 10 veces tus seguidores. Si es así, perfecto: lo comprobaremos al revisar tu perfil." : undefined;
    return ok({ account, warning });
  } catch (e) {
    return fail(scrapeErrorMessage(e), "handle");
  }
}

/** Quita una cuenta del asistente: no se borra (se conservan sus cifras e historial), queda desvinculada (#111). */
export async function removeAccount(accountId: string): Promise<ActionResult> {
  const s = await requireRole("creator");
  if (!z.uuid().safeParse(accountId).success) return fail("Cuenta no encontrada.");
  const st = await onboardingState(s.userId);
  if ("error" in st) return fail(st.error);
  const { data, error } = await createAdminClient().from("creator_accounts").update({ link_status: "unlinked", link_code: null, linked_at: null }).eq("id", accountId).eq("creator_id", s.userId).select("id");
  if (error) return fail(toUserError(error, "onboarding: quitar cuenta"));
  if (!data?.length) return fail("Cuenta no encontrada. Recarga la página.");
  await recomputeCreatorPrice(s.userId);
  return ok();
}

export async function finishAccountsStep(): Promise<ActionResult> {
  const s = await requireRole("creator");
  const st = await onboardingState(s.userId);
  if ("error" in st) return fail(st.error);
  // Sin saltarse pasos (auditoría 15/11/2026): el paso 1 (datos y edad) tiene que estar hecho.
  if (st.step < 2) return fail("Antes completa los pasos anteriores del asistente.");
  const { count, error } = await createAdminClient().from("creator_accounts").select("id", { count: "exact", head: true }).eq("creator_id", s.userId).neq("link_status", "unlinked");
  if (error) return fail(toUserError(error, "onboarding: cuentas"));
  if (!count) return fail("Añade al menos una cuenta.");
  const e = await advanceTo(s.userId, 3);
  return e ? fail(e) : ok();
}

export async function saveNiche(input: { niches: string[]; content_language: string; favorite_artists: string[] }): Promise<ActionResult> {
  const s = await requireRole("creator");
  const p = nicheSchema.safeParse(input);
  if (!p.success) {
    const i = firstIssue(p.error);
    return fail(i.error, i.field);
  }
  const st = await onboardingState(s.userId);
  if ("error" in st) return fail(st.error);
  if (st.step < 3) return fail("Antes completa los pasos anteriores del asistente.");
  const { error } = await createAdminClient().from("creators").update({ niches: p.data.niches, content_language: p.data.content_language, favorite_artists: p.data.favorite_artists }).eq("user_id", s.userId);
  if (error) return fail(toUserError(error, "onboarding: nicho"));
  const e = await advanceTo(s.userId, 4);
  return e ? fail(e) : ok();
}

/** Último paso: audiencia y precio, validados juntos, y el perfil pasa a revisión (#29, #112, #115). */
export async function savePrice(input: { price_eur: number; audience_country?: string; requested_eur?: number | null }): Promise<ActionResult> {
  const s = await requireRole("creator");
  const st = await onboardingState(s.userId);
  if ("error" in st) return fail(st.error);
  // El último paso no se salta los anteriores (nombre, cuentas y contenido): el paso guardado tiene que ser el 4.
  if (st.step < 4) return fail("Antes completa los pasos anteriores del asistente.");
  // Las cuentas se pueden quitar volviendo atrás: sin ninguna, el perfil no se envía a revisión.
  const { count, error: accErr } = await createAdminClient().from("creator_accounts").select("id", { count: "exact", head: true }).eq("creator_id", s.userId).neq("link_status", "unlinked");
  if (accErr) return fail(toUserError(accErr, "onboarding: cuentas"));
  if (!count) return fail("Añade al menos una cuenta en el paso 2 antes de enviar tu perfil.");
  // Y los datos del paso 1 (ciudad, fecha de nacimiento con 18+ y género), aunque se llame a esta acción directamente.
  const { data: me } = await createAdminClient().from("creators").select("city, birth_date, gender").eq("user_id", s.userId).maybeSingle();
  if (!me || missingDemographics(me)) return fail("Completa tu ciudad, fecha de nacimiento y género en el paso 1 antes de enviar tu perfil.");
  const ageProblem = birthDateError(me.birth_date!);
  if (ageProblem) return fail(ageProblem);
  const r = await saveProfileAndPrice(s, { audience_country: input.audience_country, price_eur: input.price_eur, requested_eur: input.requested_eur ?? null }, { onboarding: true });
  if (!r.ok) return fail(r.error ?? "No se ha podido guardar.", r.field);
  revalidatePath("/app/creador", "layout");
  revalidatePath("/app/admin");
  return ok();
}
