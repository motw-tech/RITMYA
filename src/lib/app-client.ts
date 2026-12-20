/**
 * La app (Capacitor, iOS y Android) se identifica con «RitmyaApp/<build>» en el user agent. Sin dependencias: se usa en el
 * cliente (SocialButtons); la vuelta de Google y Discord está en app-callback.ts.
 *
 * - Build 1 («RitmyaApp» sin versión): cortaba el inicio de sesión con Apple (lo tomaba como «Sin conexión»): ninguna red.
 * - Build 2: solo Apple (hoja nativa de iOS dentro de la vista web).
 * - Build 3+: Apple, Google y Discord. Google bloquea OAuth en vistas web embebidas (disallowed_useragent), así que
 *   Google y Discord vuelven a /auth/app-callback, que redirige a ritmya://auth/callback: la app abre esos dos en
 *   ASWebAuthenticationSession (Safari) y, al volver, termina el intercambio PKCE en su vista web, que tiene el
 *   verificador en su cookie.
 * - Build 4+: notificaciones push (src/lib/push, PushRegistration).
 * - Build 5+: StatusBar, SplashScreen y Haptics nativos (src/lib/native.ts) y la primera build de Android (push por
 *   FCM). En Android el user agent es el de su WebView («Android … wv»), con el mismo «RitmyaApp/<build>» al final.
 * - Build 6+: permisos de micrófono y de guardar en fotos en iOS. Es el número del protocolo con la web, no el del
 *   binario (iOS 1.0.4 build 7, Android 1.0.6 código 6).
 * - Build 7+: descargas nativas, «Sin conexión» vuelve a la última página y, en Android, Apple en Custom Tab (iOS 1.0.5
 *   build 8, Android 1.0.7 código 7).
 */
import type { OAuthProvider } from "@/lib/auth-providers";

export const APP_CALLBACK_PATH = "/auth/app-callback";
export const APP_CALLBACK_SCHEME_URL = "ritmya://auth/callback";

/** Proveedores que la app abre en ASWebAuthenticationSession (desde la build 3). */
const AUTH_SESSION_PROVIDERS: readonly OAuthProvider[] = ["google", "discord"];

/** null en el navegador; el número de build en la app («RitmyaApp» sin versión = 1). */
export function appBuild(ua: string): number | null {
  if (!/RitmyaApp/.test(ua)) return null;
  const build = Number(/RitmyaApp\/(\d+)/.exec(ua)?.[1] ?? 1);
  return Number.isFinite(build) && build >= 1 ? build : 1;
}

/**
 * Primera build de Android que abre Apple en una Custom Tab. Antes, Apple iba dentro del WebView: sin «Cancelar», y
 * Atrás volvía a la redirección de Supabase, que mandaba otra vez a Apple (punto 5 de la auditoría de la app,
 * 17/12/2026). Google Play no exige Apple, así que en esas builds no se ofrece.
 */
export const ANDROID_APPLE_TAB_BUILD = 7;

/** Proveedores que se ofrecen según dónde se abre la web (manteniendo el orden configurado). */
export function providersForClient(build: number | null, configured: readonly OAuthProvider[], platform: AppPlatform | null = null): OAuthProvider[] {
  if (build === null) return [...configured];
  const appleOk = platform !== "android" || build >= ANDROID_APPLE_TAB_BUILD;
  if (build >= 3) return configured.filter((p) => (p === "apple" && appleOk) || AUTH_SESSION_PROVIDERS.includes(p));
  if (build === 2) return configured.filter((p) => p === "apple");
  return [];
}

export type AppPlatform = "ios" | "android";

/** null en el navegador; en la app, su sistema (el WebView de Android lleva «Android» en el user agent). */
export function appPlatform(ua: string): AppPlatform | null {
  if (appBuild(ua) === null) return null;
  return /Android/.test(ua) ? "android" : "ios";
}

/** Notificaciones push: desde la build 4 (plugin @capacitor/push-notifications y permiso de APNs en la app). */
export function supportsPush(build: number | null): boolean {
  return build !== null && build >= 4;
}

/** ¿Ofrece la web las notificaciones en este user agent? (build 4+; en Android, ver también nativePushReady). */
export function pushEnabled(ua: string): boolean {
  return supportsPush(appBuild(ua));
}

/** En la app (build 3+), Google y Discord vuelven por /auth/app-callback para salir de ASWebAuthenticationSession. */
export function usesAuthSession(build: number | null, provider: OAuthProvider, platform: AppPlatform | null = null): boolean {
  if (provider === "apple") return platform === "android" && build !== null && build >= ANDROID_APPLE_TAB_BUILD;
  return build !== null && build >= 3 && AUTH_SESSION_PROVIDERS.includes(provider);
}

/** Primera build con descargas nativas (hoja de compartir en iOS, gestor de descargas en Android): bloque 3. */
export const NATIVE_DOWNLOADS_BUILD = 7;

/**
 * Qué descargas funcionan en este cliente (UI-5 y punto 3 de la auditoría de la app, 17/12/2026). En el navegador y
 * desde la build NATIVE_DOWNLOADS_BUILD, todas. Antes: en iOS un CSV (`attachment`) no hace nada, pero un PDF o un vídeo
 * se ven en la propia vista y se vuelve con el gesto; en Android el WebView no descarga nada.
 */
export function downloadSupport(build: number | null, platform: AppPlatform | null): { csv: boolean; files: boolean } {
  if (build === null || build >= NATIVE_DOWNLOADS_BUILD) return { csv: true, files: true };
  return { csv: false, files: platform !== "android" };
}

/**
 * Aviso «Actualiza la app» (punto 15 de la auditoría de la app, 17/12/2026): en la app con una build anterior a la
 * mínima de Admin → Parámetros. Sin mínima (null), nunca: así no sale antes de que la build nueva esté en las tiendas.
 */
export function needsAppUpdate(build: number | null, minBuild: number | null): boolean {
  return build !== null && minBuild !== null && build < minBuild;
}

/** Ruta que abre una notificación push al tocarla: solo rutas del propio sitio (nunca una URL de fuera ni //host). */
export function pushTarget(data: Record<string, unknown> | undefined): string | null {
  const href = data?.href;
  return typeof href === "string" && href.startsWith("/") && !href.startsWith("//") ? href : null;
}
