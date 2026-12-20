import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { applyReferral, applySignupCode, REF_RE } from "@/lib/referrals";
import { authCodeEs } from "@/lib/auth-errors";
import { safeNext } from "@/lib/safe-next";
import { markRecovery } from "@/lib/recovery-cookie";
import { isRecoverySession } from "@/lib/recovery-sign";
import { callbackFailPath, emailChangeNext } from "@/lib/auth-flow";
import { endViewAs } from "@/lib/view-as";
import { saveAppleTokens } from "@/lib/apple-auth";

/**
 * Vuelta de OAuth (Google, Discord…) y de los enlaces de Supabase con `code` (PKCE: mismo navegador donde se pidió).
 * Los enlaces con `token_hash` no se gastan aquí: se mandan a la página intermedia /auth/confirmar, donde la persona
 * pulsa "Entrar" (así las previsualizaciones de WhatsApp o del correo no consumen el enlace).
 */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);
  const next = safeNext(searchParams.get("next"));
  const go = (path: string) => NextResponse.redirect(new URL(path, origin), 303);
  // `alta=1`: enlace de confirmación del registro (lo añade callbackUrl en signUp y resendConfirmation).
  const signup = searchParams.get("alta") === "1";
  const fail = (code: string) => go(callbackFailPath(authCodeEs(code) ? code : "enlace", next, signup));

  // Error devuelto por Supabase o por el proveedor (cancelado, enlace caducado, email sin verificar…).
  const errorCode = searchParams.get("error_code") || searchParams.get("error");
  if (errorCode) {
    console.warn("[auth/callback] error:", errorCode, searchParams.get("error_description"));
    return fail(errorCode);
  }

  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type");
  if (tokenHash && type) {
    const params = new URLSearchParams({ token_hash: tokenHash, type, next });
    return go(`/auth/confirmar?${params.toString()}`);
  }

  const code = searchParams.get("code");
  if (code) {
    const supabase = await createClient();
    // Con varios flujos PKCE a la vez (p. ej. dos pestañas), Supabase añade `sb_flow_id` para saber qué verificador usar.
    const flowId = searchParams.get("sb_flow_id");
    const { data, error } = await supabase.auth.exchangeCodeForSession(code, flowId ? { flowId } : undefined);
    if (error) {
      console.warn("[auth/callback] exchangeCodeForSession:", error.code, error.message);
      return fail(error.code ?? "enlace");
    }
    // Enlace de recuperación con `code` (plantilla por defecto de Supabase): la sesión se abre aquí y no en
    // /auth/confirmar, así que también hay que dejar la marca de recuperación; si no, /auth/nueva-contrasena
    // devuelve a /recuperar?caducado=1 en bucle.
    // Si un admin estaba en «modo vista», la sesión nueva lo termina (igual que verifyEmailLink).
    await endViewAs();
    if (data.user && isRecoverySession((data as { redirectType?: string | null }).redirectType)) {
      await markRecovery(data.user.id);
      return go("/auth/nueva-contrasena");
    }
    // Sign in with Apple: guardamos sus tokens para revocarlos si borra la cuenta (App Store 5.1.1(v)).
    if (data.user && searchParams.get("p") === "apple") {
      await saveAppleTokens(data.user.id, { refresh: data.session?.provider_refresh_token, access: data.session?.provider_token });
    }
    // Referido del alta con redes: solo para cuentas recién creadas (applyReferral comprueba la antigüedad).
    const ref = searchParams.get("ref");
    // Un código de tipo (RitmyaMacro / RitmyaMusica) no es un referido: marca el tipo de alta.
    if (data.user && ref && !(await applySignupCode(data.user.id, ref, "oauth")) && REF_RE.test(ref)) await applyReferral(data.user.id, ref, "oauth");
    return go(next);
  }

  // Cambio de email con la plantilla por defecto (doble confirmación): tras el primero de los dos enlaces Supabase
  // vuelve sin `code` y con `?message=Confirmation link accepted…`. Falta confirmar el otro correo (#333); el texto de
  // la URL no se pinta, solo se usa como señal.
  if (searchParams.get("message")) return go(emailChangeNext(next, false));
  return fail("enlace");
}
