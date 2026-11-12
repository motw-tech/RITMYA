import "server-only";
import { APP_CALLBACK_SCHEME_URL } from "@/lib/app-client";
import { REF_RE } from "@/lib/referrals";
import { safeNext } from "@/lib/safe-next";

/**
 * Destino de /auth/app-callback: ritmya://auth/callback con solo los parámetros que entiende /auth/callback, validados.
 * Siempre devuelve una URL ritmya:// (si no, la hoja de inicio de sesión se quedaría abierta); sin `code` ni `error`,
 * /auth/callback muestra el error de enlace.
 */
export function appCallbackTarget(searchParams: URLSearchParams): string {
  const out = new URLSearchParams();
  const code = searchParams.get("code");
  if (code && /^[A-Za-z0-9._~-]{1,512}$/.test(code)) out.set("code", code);
  const flowId = searchParams.get("sb_flow_id");
  if (flowId && /^[A-Za-z0-9._~-]{1,128}$/.test(flowId)) out.set("sb_flow_id", flowId);
  out.set("next", safeNext(searchParams.get("next")));
  const ref = searchParams.get("ref");
  if (ref && REF_RE.test(ref)) out.set("ref", ref);
  for (const key of ["error", "error_code"] as const) {
    const v = searchParams.get(key);
    if (v && /^[A-Za-z0-9_.-]{1,64}$/.test(v)) out.set(key, v);
  }
  const description = searchParams.get("error_description");
  if (description && (out.has("error") || out.has("error_code"))) out.set("error_description", description.slice(0, 300));
  return `${APP_CALLBACK_SCHEME_URL}?${out.toString()}`;
}
