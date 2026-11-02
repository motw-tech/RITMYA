import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";

export const REF_RE = /^[a-z0-9]{6,12}$/i;

/** Asocia un creador recién registrado a quien le invitó. Idempotente; ignora códigos inválidos o el propio. */
export async function applyReferral(userId: string, code: string | null | undefined): Promise<boolean> {
  if (!code || !REF_RE.test(code)) return false;
  const admin = createAdminClient();
  const { data: referrer } = await admin.from("creators").select("user_id").eq("referral_code", code.toLowerCase()).maybeSingle();
  if (!referrer || referrer.user_id === userId) return false;
  // Solo si aún no tiene padrino (un solo nivel y una sola vez).
  const { data: me } = await admin.from("creators").select("referred_by").eq("user_id", userId).maybeSingle();
  if (!me || me.referred_by) return false;
  const { error } = await admin.from("creators").update({ referred_by: referrer.user_id, referred_at: new Date().toISOString() }).eq("user_id", userId);
  if (error) return false;
  await admin.from("activity_log").insert({ actor_id: userId, action: "referral.joined", object_type: "creator", object_id: referrer.user_id, details: { referred: userId, code } });
  return true;
}

export function referralLink(code: string) {
  const base = process.env.NEXT_PUBLIC_SITE_URL || "https://viralizamos.vercel.app";
  return `${base.replace(/\/$/, "")}/registro?ref=${code}`;
}
