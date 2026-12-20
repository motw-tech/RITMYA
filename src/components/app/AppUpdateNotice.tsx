import { headers } from "next/headers";
import { Notice } from "@/components/app/creator/ui";
import { appBuild, appPlatform, needsAppUpdate } from "@/lib/app-client";
import { getAppUpdate, getNav } from "@/lib/config";

/**
 * «Actualiza la app» arriba del panel en la app, si su build es anterior a la mínima de Admin → Parámetros. El enlace
 * es el de la tienda del pie de la web (Admin → Web → Menú); sin él, el aviso sale sin botón. Un enlace de fuera: la app
 * lo abre fuera, en la App Store o Google Play.
 */
export async function AppUpdateNotice() {
  const ua = (await headers()).get("user-agent") ?? "";
  const build = appBuild(ua);
  if (build === null) return null;
  const [cfg, nav] = await Promise.all([getAppUpdate(), getNav().catch(() => null)]);
  if (!needsAppUpdate(build, cfg.min_build)) return null;
  const url = appPlatform(ua) === "android" ? nav?.google_play_url : nav?.app_store_url;
  return (
    <div className="mb-4">
      <Notice tone="warn" title="Hay una versión nueva de la app" action={url ? <a href={url} className="vz-app-btn vz-app-btn-sm shrink-0">Actualizar</a> : undefined}>
        Actualízala para que las descargas, los enlaces de los correos y el acceso funcionen bien.
      </Notice>
    </div>
  );
}
