/**
 * Traducción de los errores de Supabase Auth a español, por código (`AuthError.code`), no por subcadenas del mensaje.
 * Sin dependencias de servidor: se usa también en el cliente y para los `?error=` del callback.
 */

type AuthLikeError = { code?: string | null; status?: number | null; message?: string | null; name?: string | null } | null | undefined;

const OTHER_BROWSER = "El enlace se abrió en otro navegador. Abre el enlace en el mismo navegador donde lo pediste, o pide uno nuevo desde este dispositivo.";

const MESSAGES: Record<string, string> = {
  invalid_credentials: "Email o contraseña incorrectos.",
  email_not_confirmed: "Confirma tu email antes de entrar. Revisa tu correo.",
  user_already_exists: "No se ha podido crear la cuenta con ese email.",
  email_exists: "No se ha podido usar ese email.",
  over_email_send_rate_limit: "Hemos enviado demasiados correos seguidos. Espera un minuto y vuelve a intentarlo.",
  over_request_rate_limit: "Demasiados intentos. Espera un poco y vuelve a intentarlo.",
  over_sms_send_rate_limit: "Demasiados intentos. Espera un poco y vuelve a intentarlo.",
  weak_password: "La contraseña es demasiado débil: usa al menos 8 caracteres con mayúscula, minúscula, número y símbolo.",
  same_password: "La nueva contraseña tiene que ser distinta de la actual.",
  email_address_invalid: "Ese email no es válido.",
  email_address_not_authorized: "No podemos enviar correos a ese email ahora mismo.",
  otp_expired: "El enlace no es válido o ha caducado. Pide uno nuevo.",
  otp_disabled: "No se puede entrar con enlace por email ahora mismo.",
  signup_disabled: "El registro está desactivado ahora mismo.",
  email_provider_disabled: "El acceso con email está desactivado ahora mismo.",
  user_not_found: "No se ha podido completar la operación.",
  user_banned: "Esta cuenta está bloqueada. Escríbenos si crees que es un error.",
  session_not_found: "Tu sesión ha caducado. Vuelve a entrar.",
  session_expired: "Tu sesión ha caducado. Vuelve a entrar.",
  refresh_token_not_found: "Tu sesión ha caducado. Vuelve a entrar.",
  refresh_token_already_used: "Tu sesión ha caducado. Vuelve a entrar.",
  flow_state_not_found: "El enlace se abrió en otro navegador o ya se usó. Ábrelo en el mismo navegador donde lo pediste o entra con tu contraseña.",
  flow_state_expired: "El enlace ha caducado. Pide uno nuevo.",
  // Enlace con `code` (PKCE) abierto en otro navegador o dispositivo: falta el verificador que guardó el que lo pidió.
  bad_code_verifier: OTHER_BROWSER,
  pkce_code_verifier_not_found: OTHER_BROWSER,
  provider_email_needs_verification: "Tu email en esa red aún no está verificado. Verifícalo allí y vuelve a intentarlo.",
  identity_already_exists: "Esa cuenta de la red social ya está vinculada a otro usuario.",
  manual_linking_disabled: "No se puede vincular esa cuenta ahora mismo.",
  provider_disabled: "Ese método de acceso está desactivado.",
  mfa_verification_failed: "El código no es correcto. Revisa la hora del móvil y vuelve a intentarlo.",
  mfa_verification_rejected: "El código no es correcto.",
  mfa_challenge_expired: "El código ha caducado. Escribe el nuevo que muestra tu app.",
  mfa_factor_not_found: "No encontramos tu verificación en dos pasos. Vuelve a configurarla.",
  mfa_totp_enroll_not_enabled: "La verificación en dos pasos no está activada en Supabase (Authentication → Multi-Factor).",
  mfa_totp_verify_not_enabled: "La verificación en dos pasos no está activada en Supabase (Authentication → Multi-Factor).",
  too_many_enrolled_mfa_factors: "Ya tienes demasiados dispositivos de verificación. Borra alguno antes de añadir otro.",
  insufficient_aal: "Esta operación necesita la verificación en dos pasos. Entra con tu código y repite.",
  reauthentication_needed: "Por seguridad, vuelve a entrar y repite el cambio.",
  reauthentication_not_valid: "El código de verificación no es correcto.",
  captcha_failed: "No hemos podido verificar que no eres un robot. Vuelve a intentarlo.",
  validation_failed: "Revisa los datos e inténtalo de nuevo.",
  request_timeout: "La solicitud ha tardado demasiado. Vuelve a intentarlo.",
  conflict: "Ha habido un conflicto al guardar. Vuelve a intentarlo.",
  // Errores de los proveedores OAuth en la vuelta (?error=…)
  access_denied: "Has cancelado el acceso. Puedes volver a intentarlo o entrar con tu email.",
  server_error: "El proveedor de acceso ha fallado. Vuelve a intentarlo o entra con tu email.",
  temporarily_unavailable: "El proveedor de acceso no está disponible. Vuelve a intentarlo en un rato.",
};

export const GENERIC_AUTH_ERROR = "No se ha podido completar la operación. Vuelve a intentarlo.";

/** Mensaje en español para un error de Supabase Auth. Registra el original en los logs del servidor. */
export function authErrorEs(error: AuthLikeError, fallback = GENERIC_AUTH_ERROR): string {
  if (!error) return fallback;
  const code = error.code ?? undefined;
  if (code && MESSAGES[code]) return MESSAGES[code];
  if (error.status === 429) return MESSAGES.over_request_rate_limit;
  if (typeof window === "undefined") console.warn("[auth] error sin traducir:", code ?? "(sin código)", error.status ?? "", error.message ?? "");
  return fallback;
}

/** Mensaje para un código suelto (los `?error=` que llegan a /entrar). Solo códigos conocidos: nunca se pinta texto de la URL. */
export function authCodeEs(code: string | null | undefined): string | undefined {
  if (!code) return undefined;
  if (code === "enlace") return "El enlace no es válido o ha caducado. Entra de nuevo o pide otro.";
  if (code === "sesion") return "Tu sesión ha caducado. Vuelve a entrar.";
  // Alta confirmada desde otro navegador: el email queda confirmado aunque la sesión no se pueda abrir aquí.
  if (code === "email_confirmado") return "Tu email ya está confirmado. Entra con tu email y tu contraseña.";
  return MESSAGES[code];
}
