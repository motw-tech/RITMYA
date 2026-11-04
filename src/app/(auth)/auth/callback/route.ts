import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { applyReferral, REF_RE } from "@/lib/referrals";
import { authCodeEs } from "@/lib/auth-errors";
import { safeNext } from "@/lib/safe-next";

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
    // Referido del alta con redes: solo para cuentas recién creadas (applyReferral comprueba la antigüedad).
    const ref = searchParams.get("ref");
    if (data.user && ref && REF_RE.test(ref)) await applyReferral(data.user.id, ref, "oauth");
    return go(next);
  }

  // Primera confirmación de un cambio de email con doble confirmación: falta la del otro correo.
  if (searchParams.get("message")) {
    const url = new URL(next, origin);
    if (url.searchParams.get("email") === "confirmado") url.searchParams.set("email", "pendiente");
    return go(`${url.pathname}${url.search}`);
  }

  return fail("enlace");
}
