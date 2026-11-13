import "server-only";
import { requireRole, requireSession, type SessionInfo } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { termsPending } from "@/lib/terms";
import { termsInOnboarding } from "@/lib/onboarding-terms";

/**
 * ¿Pide el asistente (paso 1) los términos de este creador en vez de /app/terminos? Ver termsInOnboarding. Si no se
 * puede leer su ficha, no: se queda la puerta de siempre (/app/terminos).
 */
export async function creatorAcceptsTermsInOnboarding(s: SessionInfo): Promise<boolean> {
  if (s.viewingAs || s.profile.role !== "creator" || s.profile.status === "suspended") return false;
  if (!(await termsPending(s.profile.terms_version))) return false;
  const { data, error } = await createAdminClient().from("creators").select("review_status, onboarding_step").eq("user_id", s.userId).maybeSingle();
  if (error) return false;
  return termsInOnboarding(data);
}

/**
 * requireRole("creator") del asistente de alta, salvo la puerta de los términos para quien los acepta en el paso 1
 * (creadores nuevos con Apple, Google o Discord): /app/terminos los manda aquí y aquí no se les devuelve allí. La
 * misma regla en los dos sitios (creatorAcceptsTermsInOnboarding): sin bucles. Para el resto, requireRole tal cual.
 */
export async function requireOnboardingCreator(): Promise<{ session: SessionInfo; termsPending: boolean }> {
  const s = await requireSession();
  if (await creatorAcceptsTermsInOnboarding(s)) return { session: s, termsPending: true };
  return { session: await requireRole("creator"), termsPending: false };
}
