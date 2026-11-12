import { NextResponse, type NextRequest } from "next/server";
import { appCallbackTarget } from "@/lib/app-callback";

/**
 * Vuelta de Google y Discord en la app de iOS (build 3+). La app abre esos inicios de sesión en
 * ASWebAuthenticationSession (Google no deja hacerlo en una vista web embebida); esta ruta redirige a
 * ritmya://auth/callback con los mismos parámetros (validados), la hoja se cierra y la app carga /auth/callback en su
 * vista web, donde está el verificador PKCE. No intercambia el código: no abre sesión en Safari.
 */
export function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const res = NextResponse.redirect(appCallbackTarget(searchParams), 302);
  res.headers.set("Cache-Control", "no-store");
  return res;
}
