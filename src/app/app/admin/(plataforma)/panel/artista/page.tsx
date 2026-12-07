import { PageTitle } from "@/components/app/ui";
import { requireRole } from "@/lib/auth";
import { hasPermission } from "@/lib/admin-permissions";
import { DEFAULT_ARTIST_HELP, readArtistHelp } from "@/lib/artist-help";
import { ArtistHelpForm } from "./ArtistHelpForm";
import { configVersion } from "@/lib/config-write";
import { ARTIST_HELP_KEY } from "@/lib/artist-help";

/** Admin → Panel → Ayuda del artista (#249): preguntas frecuentes del panel de las organizaciones. */
export default async function AdminArtistHelp() {
  const s = await requireRole("admin");
  // Guardar exige «Cambiar parámetros» (config.edit): sin él se ven los textos con los controles desactivados.
  const canEdit = hasPermission(s.profile, "config.edit");
  // Si no se puede leer, aviso en vez del formulario con los textos por defecto (un «Guardar» los pisaría).
  const [help, version] = await Promise.all([readArtistHelp(), configVersion(ARTIST_HELP_KEY).catch(() => undefined)]);
  return (
    <>
      <PageTitle title="Ayuda del panel del artista" intro="Lo que ven las organizaciones (artistas, sellos, distribuidoras…) en Ayuda: cómo funcionan el presupuesto, la negociación, los plazos, los avisos y las facturas. {pay_when} se sustituye por cuándo se paga un vídeo aprobado (al aprobarlo o al publicarse, según Parámetros → Vídeos y bonus)." />
      {version === undefined || !help.ok ? (
        <p role="alert" className="card text-sm text-danger">No se ha podido leer la ayuda actual: recarga la página antes de editarla.</p>
      ) : (
        <>
          {!canEdit && <p role="status" className="mb-4 rounded-lg border border-border bg-surface px-4 py-3 text-sm text-muted">Solo puedes consultar: no tienes el permiso «Cambiar parámetros».</p>}
          <fieldset disabled={!canEdit} className="contents">
            <ArtistHelpForm initial={help.help} defaults={DEFAULT_ARTIST_HELP} version={version} />
          </fieldset>
        </>
      )}
    </>
  );
}
