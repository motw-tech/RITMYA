"use client";
import { useSyncExternalStore } from "react";

/**
 * ¿Hay sesión de Supabase en este navegador? Solo mira si existe la cookie de sesión (sb-…-auth-token), sin
 * validarla: sirve para pintar "Mi panel" en la web pública sin leer cookies en el servidor, de modo que las
 * páginas públicas puedan ser estáticas. El panel valida la sesión de verdad.
 */
const hasSessionCookie = () => typeof document !== "undefined" && /(?:^|;\s*)sb-[^=;]+-auth-token(?:\.0)?=/.test(document.cookie);
const subscribe = () => () => {};

export function useSignedIn(): boolean {
  return useSyncExternalStore(subscribe, hasSessionCookie, () => false);
}
