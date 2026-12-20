import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { siteUrl } from "@/lib/env";
import { logActivity, reportError } from "@/lib/db";
import { signupCodeOf } from "@/lib/signup-codes";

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

/** Enlace de invitación del equipo (invite_links): marca quién trajo a la cuenta, sin comisión de referido. */
async function activeInviteLink(code: string): Promise<string | null> {
  return (await inviteLinkRow(code))?.code ?? null;
}

async function inviteLinkRow(code: string): Promise<{ code: string; label: string } | null> {
  const { data } = await createAdminClient().from("invite_links").select("code, label").eq("code", code.toLowerCase()).eq("active", true).maybeSingle();
  return data ?? null;
}

/** Organización dueña de un código de invitación de artistas (organizations.referral_code), si está activa. */
async function referrerOrg(code: string): Promise<{ id: string; name: string } | null> {
  const { data } = await createAdminClient().from("organizations").select("id, name, status, review_status").eq("referral_code", code.toLowerCase()).maybeSingle();
  return data && data.review_status !== "rejected" && data.status === "active" ? { id: data.id, name: data.name } : null;
}

/**
 * De quién es un código de ?ref=: de un creador (referido con comisión, solo para creadores), de una cuenta de artista
 * (referido de artistas con comisión, solo para artistas, 12/11/2026) o del equipo (enlace de invitación sin comisión,
 * vale para creadores y para artistas). null si no existe o está de baja.
 */
export async function referralCodeInfo(code: string | null | undefined): Promise<{ kind: "creator" } | { kind: "org"; label: string } | { kind: "team"; label: string } | null> {
  if (!code || !REF_RE.test(code)) return null;
  if (await activeReferrer(code)) return { kind: "creator" };
  const org = await referrerOrg(code);
  if (org) return { kind: "org", label: org.name };
  const link = await inviteLinkRow(code);
  return link ? { kind: "team", label: link.label } : null;
}

/** ¿Existe ese código de referido o de invitación? (para no decir "vienes invitado" con un código inventado o de baja). */
export async function referralCodeExists(code: string | null | undefined): Promise<boolean> {
  if (!code || !REF_RE.test(code)) return false;
  return !!(await activeReferrer(code)) || !!(await activeInviteLink(code));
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
  if (!referrer) return applyInviteLink(userId, code, source);
  if (referrer.user_id === userId) return false;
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

/**
 * Código de tipo de alta (RitmyaMacro / RitmyaMusica, bloque 6a): marca creators.signup_code. Mismas reglas que un
 * referido: solo en el alta de un creador (cuenta de menos de 10 minutos) y una sola vez. Lo usan el registro con email
 * y la vuelta del alta con Apple, Google o Discord (antes, con redes el código se perdía). true si era un código de tipo
 * (aunque no se aplique), para no tratarlo después como referido.
 */
export async function applySignupCode(userId: string, raw: string | null | undefined, source: "signup" | "oauth"): Promise<boolean> {
  const code = signupCodeOf(raw);
  if (!code) return false;
  const admin = createAdminClient();
  const [{ data: me }, { data: profile }] = await Promise.all([
    admin.from("creators").select("signup_code").eq("user_id", userId).maybeSingle(),
    admin.from("profiles").select("created_at, role").eq("id", userId).maybeSingle(),
  ]);
  if (!me || me.signup_code || !profile || profile.role !== "creator") return true;
  if (Date.now() - new Date(profile.created_at).getTime() > MAX_ACCOUNT_AGE_MIN * 60_000) return true;
  const { error } = await admin.from("creators").update({ signup_code: code }).eq("user_id", userId).is("signup_code", null);
  if (error) reportError("applySignupCode", error, { user: userId, code });
  else await logActivity(userId, "creator.signup_code", "creator", userId, { code, source });
  return true;
}

/** Alta con un enlace de invitación del equipo: guarda creators.invited_via (sin comisión). Mismas reglas de alta nueva. */
async function applyInviteLink(userId: string, code: string, source: "signup" | "oauth"): Promise<boolean> {
  const link = await activeInviteLink(code);
  if (!link) return false;
  const admin = createAdminClient();
  const [{ data: me }, { data: profile }] = await Promise.all([
    admin.from("creators").select("invited_via, referred_by").eq("user_id", userId).maybeSingle(),
    admin.from("profiles").select("created_at, role").eq("id", userId).maybeSingle(),
  ]);
  if (!me || me.invited_via || me.referred_by || !profile || profile.role !== "creator") return false;
  if (Date.now() - new Date(profile.created_at).getTime() > MAX_ACCOUNT_AGE_MIN * 60_000) return false;
  const { error } = await admin.from("creators").update({ invited_via: link }).eq("user_id", userId).is("invited_via", null);
  if (error) return false;
  await logActivity(userId, "referral.invite_link", "creator", userId, { code: link, source });
  return true;
}

/**
 * Alta de artista con un enlace: de otra cuenta de artista (referido con comisión: organizations.referred_by_org, 12
 * meses) o del equipo (organizations.invited_via, sin comisión). Solo en el alta, sobre su organización recién creada.
 */
export async function applyArtistInviteLink(userId: string, code: string | null | undefined): Promise<boolean> {
  if (!code || !REF_RE.test(code)) return false;
  const admin = createAdminClient();
  const { data: m } = await admin.from("organization_members").select("org_id").eq("user_id", userId).eq("role", "owner").maybeSingle();
  if (!m) return false;
  const sponsor = await referrerOrg(code);
  if (sponsor) {
    if (sponsor.id === m.org_id) return false;
    const { error } = await admin.from("organizations").update({ referred_by_org: sponsor.id, referred_at: new Date().toISOString() }).eq("id", m.org_id).is("referred_by_org", null);
    if (error) return false;
    await logActivity(userId, "referral.org_joined", "organization", sponsor.id, { referred: m.org_id, code });
    return true;
  }
  const link = await activeInviteLink(code);
  if (!link) return false;
  const { error } = await admin.from("organizations").update({ invited_via: link }).eq("id", m.org_id).is("invited_via", null);
  if (error) return false;
  await logActivity(userId, "referral.invite_link", "organization", m.org_id, { code: link, source: "signup" });
  return true;
}

export function referralLink(code: string) {
  const base = siteUrl();
  return `${base.replace(/\/$/, "")}/registro?ref=${code}`;
}

/** Enlace para invitar a otras cuentas de artista (abre el registro ya en «Soy artista o sello»). */
export function artistReferralLink(code: string) {
  return `${referralLink(code)}&tipo=artista`;
}
