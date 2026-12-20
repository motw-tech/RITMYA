import "server-only";
import { cookies, headers } from "next/headers";
import { appBuild, appPlatform, downloadSupport } from "@/lib/app-client";

/** Cookie para ver el diseño de la app en un navegador normal, solo en desarrollo (nunca en producción). */
export const APP_PREVIEW_COOKIE = "vz_app_preview";

/**
 * ¿La petición viene de la app de iOS (user agent «RitmyaApp…», ver app-client.ts)? Se decide en el servidor y se pasa
 * como prop a los componentes de cliente: así servidor y cliente pintan lo mismo (sin desajustes al hidratar) y sin
 * parpadeos. Dentro de la app no se enlaza a la web pública ni se ofrece el enlace por email (se abriría en Safari).
 *
 * En desarrollo, la cookie APP_PREVIEW_COOKIE hace lo mismo para revisar el diseño móvil sin el iPhone
 * (/api/dev/app-preview la pone y la quita).
 */
export async function isAppRequest(): Promise<boolean> {
  if (appBuild((await headers()).get("user-agent") ?? "") !== null) return true;
  return devPreview();
}

/**
 * ¿La petición viene de la app de iOS? Para lo que solo pide la App Store, como «Reportar» (guía 1.2, decisión 2 de la
 * auditoría de Joan): la app de Android también es «RitmyaApp/…» y no debe enseñarlo (L-UI2 / C8 del code review
 * final). La vista previa de desarrollo cuenta como iOS.
 */
export async function isIosAppRequest(): Promise<boolean> {
  const platform = appPlatform((await headers()).get("user-agent") ?? "");
  if (platform !== null) return platform === "ios";
  return devPreview();
}

/** Qué descargas ofrecer en esta petición (downloadSupport): en la app vieja, nada de botones que no hacen nada. */
export async function requestDownloads(): Promise<{ csv: boolean; files: boolean }> {
  const ua = (await headers()).get("user-agent") ?? "";
  return downloadSupport(appBuild(ua), appPlatform(ua));
}

async function devPreview(): Promise<boolean> {
  return process.env.NODE_ENV !== "production" && (await cookies()).get(APP_PREVIEW_COOKIE)?.value === "1";
}
