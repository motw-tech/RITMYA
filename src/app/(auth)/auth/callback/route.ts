import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { applyReferral, REF_RE } from "@/lib/referrals";
import { authCodeEs } from "@/lib/auth-errors";
import { safeNext } from "@/lib/safe-next";
import { markRecovery } from "@/lib/recovery-cookie";
import { isRecoverySession } from "@/lib/recovery-sign";

/**
 * Vuelta de OAuth (Google, Discord…) y de los enlaces de Supabase con `code` (PKCE: mismo navegador donde se pidió).
 * Los enlaces con `token_hash` no se gastan aquí: se mandan a la página intermedia /auth/confirmar, donde la persona
 * pulsa "Entrar" (así las previsualizaciones de WhatsApp o del correo no consumen el enlace).
 */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);
  const next = safeNext(searchParams.get("next"));
  const go = (path: string) => NextResponse.redirect(new URL(path, origin), 303);
  const fail = (code: string) => go(`/entrar?error=${encodeURIComponent(authCodeEs(code) ? code : "enlace")}&next=${encodeURIComponent(next)}`);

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
    const { data, error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) {
      console.warn("[auth/callback] exchangeCodeForSession:", error.code, error.message);
      return fail(error.code ?? "enlace");
    }
    // Enlace de recuperación con `code` (plantilla por defecto de Supabase): la sesión se abre aquí y no en
    // /auth/confirmar, así que también hay que dejar la marca de recuperación; si no, /auth/nueva-contrasena
    // devuelve a /recuperar?caducado=1 en bucle.
    if (data.user && isRecoverySession((data as { redirectType?: string | null }).redirectType, data.session?.access_token)) {
      await markRecovery(data.user.id);
      return go("/auth/nueva-contrasena");
    }
    // Referido del alta con redes: solo para cuentas recién creadas (applyReferral comprueba la antigüedad).
    const ref = searchParams.get("ref");
    if (data.user && ref && REF_RE.test(ref)) await applyReferral(data.user.id, ref, "oauth");
    return go(next);
  }

  // (El aviso de «falta el otro correo» de un cambio de email lo decide verifyEmailLink en /auth/confirmar, #333.)
  return fail("enlace");
}
