"use server";
import { redirect, RedirectType } from "next/navigation";
import { draftMode } from "next/headers";
import { z } from "zod";
import type { EmailOtpType } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getAuthUser, getSession, homeFor, startFor } from "@/lib/auth";
import { clearRecovery, hasRecovery, markRecovery } from "@/lib/recovery-cookie";
import { applyArtistInviteLink, applyReferral } from "@/lib/referrals";
import { passwordMessage, passwordOk } from "@/lib/password";
import { authErrorEs } from "@/lib/auth-errors";
import { safeNext } from "@/lib/safe-next";
import { emailChangeDone, emailChangeNext, postLoginPath } from "@/lib/auth-flow";
import { clearLimit, clientIp, emailKey, hitAll, hitLimit, ipKey, LIMITS, RATE_LIMITED, underLimit } from "@/lib/rate-limit";
import { endViewAs } from "@/lib/view-as";
import { getTermsVersion } from "@/lib/terms";
import { sendEmail, simpleMail } from "@/lib/email";
import { siteUrl } from "@/lib/env";
import { logActivity, reportError } from "@/lib/db";
import { signupCodeOf } from "@/lib/signup-codes";
import { markPasswordSet } from "@/lib/admin-users";
import { forgetPushDevices } from "@/lib/push/cookie";

export interface AuthState {
  error?: string;
  info?: string;
  /** Código del error para que el formulario ofrezca algo más (p. ej. reenviar la confirmación). */
  code?: string;
  /** Valores enviados, para no vaciar el formulario si falla. Nunca incluye contraseñas. */
  values?: Record<string, string>;
  /** Destino tras una acción correcta que navega desde el cliente (ver acceptTerms). */
  redirectTo?: string;
}

/** `signup`: enlace de confirmación del alta (si falla por abrirse en otro navegador, el email ya queda confirmado). */
const callbackUrl = (next: string, signup = false) => `${siteUrl()}/auth/callback?next=${encodeURIComponent(safeNext(next))}${signup ? "&alta=1" : ""}`;

const email = z.string().trim().toLowerCase().email("Email no válido").max(254, "Email no válido");

/* ---------- Registro ---------- */
const signUpSchema = z.object({
  full_name: z.string().trim().min(2, "Dinos tu nombre").max(120, "El nombre es demasiado largo"),
  email,
  password: z.string().refine(passwordOk, { message: "La contraseña necesita mínimo 8 caracteres (máximo 72), una mayúscula, una minúscula, un número y un símbolo." }),
  consent: z.string().optional(),
  ref: z.string().trim().max(20).optional(),
  kind: z.enum(["creator", "artist"]).optional(),
  org_name: z.string().trim().max(120, "El nombre es demasiado largo").optional(),
});

export async function signUp(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const raw = Object.fromEntries(formData) as Record<string, string>;
  const values = { full_name: raw.full_name ?? "", email: raw.email ?? "", consent: raw.consent ? "on" : "", kind: raw.kind === "artist" ? "artist" : "creator", org_name: raw.org_name ?? "" };
  const parsed = signUpSchema.safeParse(raw);
  if (!parsed.success) {
    const pw = typeof raw.password === "string" && !passwordOk(raw.password) && parsed.error.issues.some((i) => i.path[0] === "password");
    return { error: pw ? passwordMessage(raw.password) : (parsed.error.issues[0]?.message ?? "Revisa los campos"), values };
  }
  const d = parsed.data;
  if (!d.consent) return { error: "Tienes que aceptar los términos y la política de privacidad y confirmar que tienes 18 años o más.", values };
  // Con el código de un creador el formulario solo deja darse de alta como creador; con un enlace del equipo, las dos.
  const artist = d.kind === "artist";
  if (artist && (d.org_name ?? "").length < 2) return { error: "Escribe el nombre del artista o del sello.", values };
  if (!(await hitLimit(ipKey("signup", await clientIp()), LIMITS.signupIp))) return { error: RATE_LIMITED, values };

  // El trigger crea la cuenta como creador; si es de artista, se convierte justo después (abajo) y su organización
  // queda en revisión (reunión del 07/11/2026).
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email: d.email,
    password: d.password,
    options: { data: { full_name: d.full_name }, emailRedirectTo: callbackUrl("/app", true) },
  });
  if (error) {
    // Mismo resultado exista o no la cuenta: no revelamos qué emails están registrados.
    if (error.code === "user_already_exists" || error.code === "email_exists") redirect(`/auth/confirmar?email=${encodeURIComponent(d.email)}`);
    return { error: authErrorEs(error), values };
  }
  // Cuenta nueva de verdad (una ya registrada vuelve sin identidades): constancia del consentimiento y referido. Una
  // registrada sin confirmar vuelve con su usuario real: si su perfil ya tiene los términos aceptados, es un segundo envío
  // del formulario (o de otra persona con ese email) y no se repite nada (ni otra organización ni otro referido).
  const fresh = data.user && (data.user.identities?.length ?? 0) > 0
    ? !(await createAdminClient().from("profiles").select("terms_accepted_at").eq("id", data.user.id).maybeSingle()).data?.terms_accepted_at
    : false;
  if (data.user && fresh) {
    const admin = createAdminClient();
    const version = await getTermsVersion();
    await admin.from("profiles").update({ terms_accepted_at: new Date().toISOString(), terms_version: version }).eq("id", data.user.id);
    await logActivity(data.user.id, "auth.terms_accepted", "profile", data.user.id, { version, source: "signup" });
    if (artist) {
      await createPendingArtist(data.user.id, d.email, d.full_name, d.org_name ?? d.full_name);
      if (d.ref) await applyArtistInviteLink(data.user.id, d.ref);
    } else if (signupCodeOf(d.ref)) {
      // Código de tipo (RitmyaMacro / RitmyaMusica): no es un referido; queda marcado para que Ritmya lo revise.
      const code = signupCodeOf(d.ref);
      const { error: codeError } = await admin.from("creators").update({ signup_code: code }).eq("user_id", data.user.id);
      if (codeError) reportError("signUp: código de tipo", codeError, { user: data.user.id, code });
      else await logActivity(data.user.id, "creator.signup_code", "creator", data.user.id, { code });
    } else if (d.ref) await applyReferral(data.user.id, d.ref, "signup");
  }

  // Si la confirmación por email está desactivada en Supabase, ya hay sesión.
  if (data.session) redirect("/app");
  redirect(`/auth/confirmar?email=${encodeURIComponent(d.email)}`);
}

/**
 * Alta pública de artista o sello: el perfil pasa a artista, se crea su organización en revisión (review_status
 * 'pending': entra y lo ve todo, pero no puede enviar campañas hasta que Ritmya la acepte) y se avisa a los admins.
 * Si algo falla, la cuenta queda como creador y se avisa para revisarla a mano.
 */
async function createPendingArtist(userId: string, mail: string, fullName: string, orgName: string) {
  const admin = createAdminClient();
  try {
    const { error: e1 } = await admin.from("profiles").update({ role: "artist" }).eq("id", userId);
    if (e1) throw e1;
    const { data: org, error: e2 } = await admin.from("organizations").insert({ name: orgName, review_status: "pending", created_by: userId }).select("id").single();
    if (e2) throw e2;
    const { error: e3 } = await admin.from("organization_members").insert({ org_id: org.id, user_id: userId, email: mail, full_name: fullName.trim() || null, role: "owner", status: "active" });
    if (e3) throw e3;
    await logActivity(userId, "org.signup", "organization", org.id, { name: orgName });
    const { mailAdmins } = await import("@/lib/campaign-flow");
    mailAdmins("cuenta de artista nueva", { name: fullName, email: mail }, `${fullName} ha creado la cuenta de artista «${orgName}». Revísala y acéptala para que pueda enviar campañas.`, `/app/admin/artistas/${org.id}`);
  } catch (e) {
    reportError("signUp: alta de artista", e, { user: userId });
  }
}

/* ---------- Entrar con contraseña ---------- */
const signInSchema = z.object({
  email,
  password: z.string().min(1, "Escribe tu contraseña").max(200),
  next: z.string().max(512).optional(),
});

export async function signIn(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const parsed = signInSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Revisa los campos" };
  const d = parsed.data;
  // Por IP (todos los intentos) y por cuenta desde esa IP (solo los fallos; se borra al acertar). La cuenta va unida
  // a la IP para que nadie pueda dejar fuera a otra persona fallando a propósito con su email desde otro sitio.
  const ip = await clientIp();
  const accountKey = `${emailKey("login", d.email)}|${ip}`;
  const [ipOk, accountOk] = await Promise.all([hitLimit(ipKey("login", ip), LIMITS.loginIp), underLimit(accountKey, LIMITS.loginEmail)]);
  if (!ipOk || !accountOk) return { error: RATE_LIMITED };

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithPassword({ email: d.email, password: d.password });
  if (error) {
    if (error.code === "invalid_credentials") await hitLimit(accountKey, LIMITS.loginEmail);
    return { error: authErrorEs(error), code: error.code ?? undefined };
  }
  await clearLimit(accountKey);
  // Ha entrado con su contraseña: es suya (cuentas creadas desde el panel, 16/11/2026).
  if (data.user) await markPasswordSet(data.user.id);
  // Con el destino por defecto (/app), directamente a su panel: /app solo redirigiría allí (un salto menos). Si no se
  // puede leer el rol, /app decide como siempre.
  const next = safeNext(d.next);
  let home: string | null = null;
  if (next === "/app" && data.user) {
    const { data: profile } = await createAdminClient().from("profiles").select("role").eq("id", data.user.id).maybeSingle();
    home = profile?.role ? startFor(profile.role) : null;
  }
  // Sustituye al acceso en el historial: volver desde la primera pantalla no lleva otra vez al login.
  redirect(postLoginPath(next, home), RedirectType.replace);
}

/* ---------- Correos: enlace para entrar, recuperar contraseña, reenviar confirmación ---------- */
async function mailAllowed(scope: string, mail: string) {
  return hitAll([
    [ipKey(scope, await clientIp()), LIMITS.mailIp],
    [emailKey(scope, mail), LIMITS.mailEmail],
  ]);
}

/*
 * Los errores de Supabase (incluido el 429 por enviar dos correos seguidos al mismo email) no se enseñan: solo
 * ocurren cuando la cuenta existe, así que mostrarlos revelaría qué emails están registrados. Se registran en los
 * logs y se responde con el mensaje genérico; los abusos los corta nuestro propio límite (mailAllowed).
 */

export async function sendMagicLink(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const e = email.safeParse(formData.get("email"));
  if (!e.success) return { error: "Email no válido" };
  if (!(await mailAllowed("magic", e.data))) return { error: RATE_LIMITED };
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithOtp({
    email: e.data,
    options: { emailRedirectTo: callbackUrl(String(formData.get("next") ?? "/app")), shouldCreateUser: false },
  });
  if (error) {
        console.warn("[auth] enlace no enviado:", error.code, error.message);
        reportError("auth.magic_link_send", error);
  }
  return { info: "Si hay una cuenta con ese email, te hemos enviado un enlace para entrar. Revisa tu correo (y la carpeta de spam)." };
}

export async function requestPasswordReset(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const e = email.safeParse(formData.get("email"));
  if (!e.success) return { error: "Email no válido", values: { email: String(formData.get("email") ?? "") } };
  if (!(await mailAllowed("recovery", e.data))) return { error: RATE_LIMITED, values: { email: e.data } };
  const supabase = await createClient();
  const { error } = await supabase.auth.resetPasswordForEmail(e.data, { redirectTo: callbackUrl("/auth/nueva-contrasena") });
  if (error) {
        console.warn("[auth] recuperación no enviada:", error.code, error.message);
        reportError("auth.recovery_send", error);
  }
  return { info: "Si hay una cuenta con ese email, te hemos enviado un enlace para crear una contraseña nueva. Revisa tu correo (y la carpeta de spam).", values: { email: e.data } };
}

export async function resendConfirmation(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const e = email.safeParse(formData.get("email"));
  if (!e.success) return { error: "Email no válido" };
  if (!(await mailAllowed("resend", e.data))) return { error: RATE_LIMITED };
  const supabase = await createClient();
  const { error } = await supabase.auth.resend({ type: "signup", email: e.data, options: { emailRedirectTo: callbackUrl("/app", true) } });
  if (error) {
        console.warn("[auth] confirmación no reenviada:", error.code, error.message);
        reportError("auth.confirmation_resend", error);
  }
  return { info: "Si tu cuenta está pendiente de confirmar, te hemos reenviado el email. Puede tardar un par de minutos." };
}

/* ---------- Página intermedia de los enlaces (/auth/confirmar con token_hash) ---------- */
const OTP_TYPES = ["signup", "invite", "magiclink", "recovery", "email_change", "email"] as const;

/** Gasta el token del enlace solo cuando la persona pulsa "Entrar" (POST), no al abrirlo ni al previsualizarlo. */
export async function verifyEmailLink(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const p = z.object({ token_hash: z.string().min(10).max(200), type: z.enum(OTP_TYPES), next: z.string().max(512).optional() }).safeParse(Object.fromEntries(formData));
  if (!p.success) return { error: "El enlace no es válido. Pide uno nuevo." };
  if (!(await hitLimit(ipKey("verify", await clientIp()), LIMITS.loginIp))) return { error: RATE_LIMITED };
  const supabase = await createClient();
  // Si en este navegador había otra sesión abierta, la sustituye la de la cuenta del enlace.
  const { data, error } = await supabase.auth.verifyOtp({ token_hash: p.data.token_hash, type: p.data.type as EmailOtpType });
  if (error) return { error: authErrorEs(error, "El enlace no es válido o ha caducado. Pide uno nuevo."), code: error.code ?? undefined };
  await endViewAs();
  if (p.data.type === "recovery") {
    // Supabase registra el enlace de recuperación como «otp», igual que un enlace mágico: la marca firmada es lo
    // que permite fijar la contraseña nueva sin escribir la actual (#306).
    if (data.user) await markRecovery(data.user.id);
    redirect("/auth/nueva-contrasena");
  }
  // Cambio de email con doble confirmación: tras el primero de los dos enlaces aún falta el otro (#333).
  if (p.data.type === "email_change") redirect(emailChangeNext(safeNext(p.data.next), emailChangeDone(data)));
  redirect(safeNext(p.data.next));
}

/* ---------- Contraseña nueva (tras el enlace de recuperación) ---------- */
/**
 * Solo con una sesión abierta por un enlace de recuperación de hace menos de 30 minutos (#306): quien ha entrado con
 * su contraseña (o con una red social) cambia la contraseña en «Mi cuenta», escribiendo la actual.
 */
export async function setNewPassword(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const user = await getAuthUser();
  if (!user) return { error: "Tu enlace ha caducado. Pide otro desde «¿Has olvidado tu contraseña?»." };
  if (!(await hasRecovery(user.id))) return { error: "Para cambiar la contraseña sin escribir la actual hace falta un enlace de recuperación reciente. Pide otro desde «¿Has olvidado tu contraseña?» o cámbiala desde tu cuenta." };
  const password = String(formData.get("password") ?? "");
  const confirm = String(formData.get("confirm") ?? "");
  if (password !== confirm) return { error: "Las dos contraseñas no coinciden." };
  if (!passwordOk(password)) return { error: passwordMessage(password) };
  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({ password });
  if (error) {
    if (error.code === "insufficient_aal") redirect("/auth/mfa?next=/auth/nueva-contrasena");
    return { error: authErrorEs(error) };
  }
  await markPasswordSet(user.id);
  // La marca de recuperación es de un solo uso. El resto de dispositivos tienen que volver a entrar.
  await clearRecovery();
  await supabase.auth.signOut({ scope: "others" });
  await logActivity(user.id, "auth.password_reset", "profile", user.id);
  if (user.email) await sendEmail(simpleMail(user.email, "Tu contraseña ha cambiado", "Hola, acabamos de cambiar la contraseña de tu cuenta de Ritmya y hemos cerrado la sesión en tus otros dispositivos. Si no has sido tú, recupera tu contraseña ahora y escríbenos a hola@ritmya.com.", { label: "Recuperar contraseña", href: `${siteUrl()}/recuperar` }));
  redirect("/app");
}

/* ---------- Términos (consentimiento) ---------- */
export async function acceptTerms(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const s = await getSession();
  if (!s) redirect("/entrar");
  if (s.viewingAs) return { error: "Estás en modo vista (solo lectura)." };
  if (formData.get("consent") !== "on") return { error: "Tienes que aceptar los términos y la política de privacidad para continuar." };
  // Ritmya es para mayores de 18 años (C3 de la auditoría de Joan): se confirma junto a los términos.
  if (formData.get("adult") !== "on") return { error: "Ritmya es solo para mayores de 18 años: confírmalo para continuar." };
  const version = await getTermsVersion();
  if (!version) return { error: "No se ha podido guardar. Vuelve a intentarlo." };
  const admin = createAdminClient();
  const { error } = await admin.from("profiles").update({ terms_accepted_at: new Date().toISOString(), terms_version: version }).eq("id", s.userId);
  if (error) return { error: "No se ha podido guardar. Vuelve a intentarlo." };
  await logActivity(s.userId, "auth.terms_accepted", "profile", s.userId, { version, source: "app" });
  await logActivity(s.userId, "auth.age_confirmed", "profile", s.userId, { source: "terms", via: "checkbox" });
  // No se hace redirect() aquí (#421): la página de destino se pintaría en esta misma petición con la sesión de
  // loadSession (cache de React), que aún tiene la versión antigua de los términos, y requireRole devolvería a
  // /app/terminos. El formulario navega desde el cliente con una petición nueva.
  return { redirectTo: safeNext(formData.get("next")) };
}

/* ---------- Cerrar sesión ---------- */
const SIGNED_OUT_PATH = "/entrar?salida=1";

/**
 * En modo vista, "Cerrar sesión" solo sale del modo vista y vuelve al admin; si no, cierra la sesión de ESTE navegador
 * (#357: no la de los demás dispositivos) y la vista previa de borradores, que no debe sobrevivir a la sesión (#359).
 */
export async function signOut() {
  if (await endViewAs()) redirect("/app/admin");
  const supabase = await createClient();
  // Este iPhone deja de recibir los push de la cuenta (si es la app).
  await forgetPushDevices(null);
  await supabase.auth.signOut({ scope: "local" });
  (await draftMode()).disable();
  // A la pantalla de acceso con el aviso «Has cerrado sesión» (antes, a la web pública: en la app parecía que se había
  // ido a otro sitio y no que se había cerrado la sesión).
  redirect(SIGNED_OUT_PATH);
}

/** «Cerrar sesión en todos los dispositivos» (Mi cuenta): revoca todas las sesiones de la cuenta y lo registra (#357). */
export async function signOutEverywhere() {
  const s = await getSession();
  if (!s) redirect("/entrar");
  if (s.viewingAs) redirect(`${homeFor(s.profile.role)}/cuenta?solo-lectura=1`);
  await forgetPushDevices(s.userId, { everywhere: true });
  const supabase = await createClient();
  const { error } = await supabase.auth.signOut({ scope: "global" });
  // SEC-02: se registra lo que pasó de verdad. Si Auth no responde, al menos se cierra la de este navegador y se dice
  // que los demás no se han podido confirmar (antes se registraba el cierre global aunque fallara).
  if (error) {
    reportError("signOutEverywhere", error, { userId: s.userId });
    await logActivity(s.userId, "auth.signed_out_everywhere_failed", "profile", s.userId, { error: error.message });
    await supabase.auth.signOut({ scope: "local" });
  } else await logActivity(s.userId, "auth.signed_out_everywhere", "profile", s.userId);
  (await draftMode()).disable();
  redirect(error ? "/entrar?salida=parcial" : SIGNED_OUT_PATH);
}
