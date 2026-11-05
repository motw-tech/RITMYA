import { PageTitle } from "@/components/app/ui";
import { requireRole } from "@/lib/auth";
import { hasPermission } from "@/lib/admin-permissions";
import { Card } from "@/components/app/ui";
import { getAuthContent, getAuthVideos, getDraftKeys } from "@/lib/config";
import { getEnabledProviders } from "@/lib/auth-settings";
import { VideoManager } from "@/app/app/admin/web/videos/VideoManager";
import { AuthForm } from "./AuthForm";
import { siteUrl } from "@/lib/env";
import { configVersion } from "@/lib/config-write";

export default async function Page() {
  const s = await requireRole("admin");
  // Guardar (textos, botones y vídeos) exige «Cambiar parámetros» (config.edit): sin él se ve todo con los controles desactivados.
  const canEdit = hasPermission(s.profile, "config.edit");
  // Los vídeos y su versión salen de la misma lectura del editor (para no pisar otro guardado, #364).
  const [auth, videos, drafts, enabled, version] = await Promise.all([getAuthContent(), getAuthVideos("editor"), getDraftKeys(), getEnabledProviders(), configVersion("public.auth").catch(() => undefined)]);
  const site = siteUrl();
  return (
    <>
      <PageTitle title="Registro y acceso" intro="La pantalla de entrar y registro: textos, con qué redes se puede acceder (además del email) y sus logos." />
      {!canEdit && <p role="status" className="mb-4 rounded-lg border border-border bg-surface px-4 py-3 text-sm text-muted">Solo puedes consultar: no tienes el permiso «Cambiar parámetros».</p>}
      <fieldset disabled={!canEdit} className="contents">
      <div className="space-y-6">
        <Card title="Vídeos de fondo">
          <p className="help mb-4">Los clips que flotan detrás del titular en /entrar y /registro. Sube mp4 en vertical (se reproducen en silencio y en bucle). Si no pones ninguno, se usan los vídeos del móvil de la home; sin ninguno de los dos, tarjetas de color.</p>
          <VideoManager initial={videos} hasDraft={drafts.has("public.auth_videos")} version={drafts.version("public.auth_videos")} configKey="public.auth_videos" folder="auth" saveLabel="Guardar vídeos de fondo" savedText="Guardado. La pantalla de acceso ya los muestra." />
        </Card>
        {version === undefined ? (
          <p role="alert" className="card text-sm text-danger">No se ha podido leer la versión actual de la pantalla de acceso: recarga la página antes de editarla.</p>
        ) : (
          <AuthForm initial={auth} version={version} callbackUrl={`${site}/auth/callback`} enabled={enabled ? Array.from(enabled) : null} />
        )}
      </div>
      </fieldset>
    </>
  );
}
