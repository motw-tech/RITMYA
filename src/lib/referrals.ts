import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { siteUrl } from "@/lib/env";
import { logActivity } from "@/lib/db";

export const REF_RE = /^[a-z0-9]{6,12}$/i;

/** Una cuenta solo recibe padrino en su alta: si tiene más de estos minutos, nunca se le asigna. */
const MAX_ACCOUNT_AGE_MIN = 10;

/**
 * Padrino válido para ese código: un creador que no está dado de baja ni bloqueado (perfil suspendido o cuenta
 * bloqueada). La baja deja el perfil «suspended» y la cuenta bloqueada, así que basta con mirar los dos estados.
 */
async function activeReferrer(code: string): Promise<{ user_id: string } | null> {
  const admin = createAdminClient();
  const { data } = await admin.from("creators").select("user_id, review_status").eq("referral_code", code.toLowerCase()).maybeSingle();
  if (!data || data.review_status === "suspended") return null;
  const { data: profile } = await admin.from("profiles").select("status").eq("id", data.user_id).maybeSingle();
  return profile && profile.status !== "suspended" ? { user_id: data.user_id } : null;
}

/** ¿Existe ese código de referido? (para no decir "vienes invitado" con un código inventado o de una cuenta de baja). */
export async function referralCodeExists(code: string | null | undefined): Promise<boolean> {
  if (!code || !REF_RE.test(code)) return false;
  return !!(await activeReferrer(code));
}

/**
 * Asocia un creador recién registrado a quien le invitó. Solo en el alta (cuenta de menos de 10 minutos, sin vídeos
 * ni movimientos) y desde fuentes que el usuario no puede editar después (formulario de registro o URL de vuelta
 * del alta con redes). Idempotente; ignora códigos inválidos o el propio.
 */
export async function applyReferral(userId: string, code: string | null | undefined, source: "signup" | "oauth"): Promise<boolean> {
  if (!code || !REF_RE.test(code)) return false;
  const admin = createAdminClient();
  const referrer = await activeReferrer(code);
  if (!referrer || referrer.user_id === userId) return false;
  const [{ data: me }, { data: profile }, { count: earnings }, { count: applications }] = await Promise.all([
    admin.from("creators").select("referred_by").eq("user_id", userId).maybeSingle(),
    admin.from("profiles").select("created_at, role").eq("id", userId).maybeSingle(),
    admin.from("earnings").select("id", { count: "exact", head: true }).eq("creator_id", userId),
    admin.from("campaign_applications").select("id", { count: "exact", head: true }).eq("creator_id", userId),
  ]);
  // Solo si aún no tiene padrino (un solo nivel y una sola vez), es creador y la cuenta es nueva y sin actividad.
  if (!me || me.referred_by || !profile || profile.role !== "creator") return false;
  if (Date.now() - new Date(profile.created_at).getTime() > MAX_ACCOUNT_AGE_MIN * 60_000) return false;
  if ((earnings ?? 0) > 0 || (applications ?? 0) > 0) return false;
  const { error } = await admin.from("creators").update({ referred_by: referrer.user_id, referred_at: new Date().toISOString() }).eq("user_id", userId).is("referred_by", null);
  if (error) return false;
  await logActivity(userId, "referral.joined", "creator", referrer.user_id, { referred: userId, code, source });
  return true;
}

export function referralLink(code: string) {
  const base = siteUrl();
  return `${base.replace(/\/$/, "")}/registro?ref=${code}`;
}
