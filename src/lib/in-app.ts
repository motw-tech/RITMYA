import "server-only";
import { cookies, headers } from "next/headers";
import { appBuild } from "@/lib/app-client";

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
  return process.env.NODE_ENV !== "production" && (await cookies()).get(APP_PREVIEW_COOKIE)?.value === "1";
}
