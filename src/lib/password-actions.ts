"use server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { adminMfaStatus, getAccountAuth, homeFor, requireSession, type SessionInfo } from "@/lib/auth";
import { authErrorEs } from "@/lib/auth-errors";
import { passwordMessage, passwordOk } from "@/lib/password";
import { reauthenticate } from "@/lib/reauth";
import { sendEmail, simpleMail } from "@/lib/email";
import { siteUrl } from "@/lib/env";
import { logActivity } from "@/lib/db";
import { markPasswordSet } from "@/lib/admin-users";

export interface PwResult {
  ok: boolean;
  error?: string;
  info?: string;
}

const VIEW_ONLY = "Estás en modo vista (solo lectura).";
const SUSPENDED = "Tu cuenta está suspendida. Escríbenos a hola@ritmya.com si crees que es un error.";

/**
 * Sesión para cambiar la contraseña o el email: nunca en modo vista ni con la cuenta suspendida (una cuenta
 * suspendida no debe poder cambiar sus credenciales mientras se revisa). Con los términos pendientes sí se puede:
 * proteger la cuenta (cambiar la contraseña o el email) no depende de aceptar las condiciones, y bloquearlo solo
 * impediría asegurarla. Devuelve el error para el formulario o la sesión.
 */
async function credentialSession(): Promise<{ error: string } | { s: SessionInfo }> {
  const s = await requireSession();
  if (s.viewingAs) return { error: VIEW_ONLY };
  if (s.profile.status === "suspended") return { error: SUSPENDED };
  // Un admin con verificación en dos pasos solo cambia credenciales con la sesión verificada (aal2): con solo la
  // contraseña (robada) no puede cambiarla ni cambiar el email, aunque esto vaya con la service role.
  if (s.profile.role === "admin" && !(await adminMfaStatus()).ok) return { error: "Antes de cambiar tus credenciales, verifica tu sesión con el código de tu app de autenticación (vuelve a entrar en el panel)." };
  return { s };
}

/**
 * Cambia la contraseña. Si la cuenta ya tiene una (se mira en auth.users, no en metadatos editables por el usuario),
 * exige la actual; si no (alta por el admin, Google, enlace de acceso), exige haber entrado hace poco.
 * Después cierra la sesión en el resto de dispositivos y avisa por email.
 */
export async function changePasswordSecure(input: { current?: string; next: string; confirm: string }): Promise<PwResult> {
  const g = await credentialSession();
  if ("error" in g) return { ok: false, error: g.error };
  const s = g.s;
  const p = z.object({ current: z.string().max(200).optional(), next: z.string().max(200), confirm: z.string().max(200) }).safeParse(input);
  if (!p.success) return { ok: false, error: "Datos no válidos." };
  if (p.data.next !== p.data.confirm) return { ok: false, error: "Las dos contraseñas nuevas no coinciden." };
  if (!passwordOk(p.data.next)) return { ok: false, error: passwordMessage(p.data.next) };
  if (p.data.current && p.data.current === p.data.next) return { ok: false, error: "La nueva tiene que ser distinta de la actual." };
  const reauthError = await reauthenticate(s, p.data.current);
  if (reauthError) return { ok: false, error: reauthError };

  // Ya verificada la identidad, se cambia con la service role (no depende de "Secure password change" ni de la
  // antigüedad de la sesión). Supabase cierra entonces TODAS las sesiones del usuario: volvemos a abrir la de este
  // navegador con la contraseña nueva, así el resto de dispositivos tienen que volver a entrar.
  const admin = createAdminClient();
  const { email } = await getAccountAuth(s);
  const { error } = await admin.auth.admin.updateUserById(s.userId, { password: p.data.next });
  if (error) return { ok: false, error: authErrorEs(error) };
  await markPasswordSet(s.userId);
  const supabase = await createClient();
  const { error: e2 } = await supabase.auth.signInWithPassword({ email, password: p.data.next });
  if (e2) console.warn("[auth] no se pudo reabrir la sesión tras cambiar la contraseña", e2.code);
  await logActivity(s.userId, "auth.password_changed", "profile", s.userId);
  await sendEmail(simpleMail(s.email, "Tu contraseña ha cambiado", "Hola, acabamos de cambiar la contraseña de tu cuenta de Ritmya y hemos cerrado la sesión en tus otros dispositivos. Si no has sido tú, recupera tu contraseña ahora y escríbenos a hola@ritmya.com.", { label: "Recuperar contraseña", href: `${siteUrl()}/recuperar` }));
  return { ok: true };
}

/** ¿La cuenta que se está mostrando tiene contraseña? (en modo vista, la del usuario observado). */
export async function hasPasswordSet(): Promise<boolean> {
  const s = await requireSession();
  return (await getAccountAuth(s)).hasPassword;
}

/**
 * Pide el cambio de email. Exige reautenticación y deja constancia. Con "Secure email change" (por defecto en Supabase)
 * hay que confirmar desde el email actual y desde el nuevo; el enlace vuelve a Mi cuenta con el resultado.
 */
export async function requestEmailChange(input: { email: string; password?: string }): Promise<PwResult> {
  const g = await credentialSession();
  if ("error" in g) return { ok: false, error: g.error };
  const s = g.s;
  const p = z.object({ email: z.string().trim().toLowerCase().email().max(254), password: z.string().max(200).optional() }).safeParse(input);
  if (!p.success) return { ok: false, error: "Email no válido." };
  if (p.data.email === s.email.toLowerCase()) return { ok: false, error: "Ese ya es tu email." };
  const reauthError = await reauthenticate(s, p.data.password);
  if (reauthError) return { ok: false, error: reauthError };
  const supabase = await createClient();
  const back = `${homeFor(s.profile.role)}/cuenta?email=confirmado`;
  const { error } = await supabase.auth.updateUser({ email: p.data.email }, { emailRedirectTo: `${siteUrl()}/auth/callback?next=${encodeURIComponent(back)}` });
  if (error) {
    if (error.code === "email_exists" || error.code === "user_already_exists" || error.code === "email_address_invalid") return { ok: false, error: "No se ha podido cambiar el email. Si ya lo usas en otra cuenta, escríbenos a hola@ritmya.com." };
    return { ok: false, error: authErrorEs(error) };
  }
  await logActivity(s.userId, "auth.email_change_requested", "profile", s.userId, { from: s.email, to: p.data.email });
  return { ok: true, info: "Te hemos enviado un enlace a tu email actual y otro al nuevo: confírmalo en los dos para completar el cambio." };
}
