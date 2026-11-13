import "server-only";
import { headers } from "next/headers";
import { appBuild } from "@/lib/app-client";

/**
 * ¿La petición viene de la app de iOS (user agent «RitmyaApp…», ver app-client.ts)? Se decide en el servidor y se pasa
 * como prop a los componentes de cliente: así servidor y cliente pintan lo mismo (sin desajustes al hidratar) y sin
 * parpadeos. Dentro de la app no se enlaza a la web pública ni se ofrece el enlace por email (se abriría en Safari).
 */
export async function isAppRequest(): Promise<boolean> {
  return appBuild((await headers()).get("user-agent") ?? "") !== null;
}
