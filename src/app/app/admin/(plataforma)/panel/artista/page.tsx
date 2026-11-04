import { PageTitle } from "@/components/app/ui";
import { requireRole } from "@/lib/auth";
import { DEFAULT_ARTIST_HELP, getArtistHelp } from "@/lib/artist-help";
import { ArtistHelpForm } from "./ArtistHelpForm";
import { configVersion } from "@/lib/config-write";
import { ARTIST_HELP_KEY } from "@/lib/artist-help";

/** Admin → Panel → Ayuda del artista (#249): preguntas frecuentes del panel de las organizaciones. */
export default async function AdminArtistHelp() {
  await requireRole("admin");
  const [help, version] = await Promise.all([getArtistHelp(), configVersion(ARTIST_HELP_KEY).catch(() => undefined)]);
  return (
    <>
      <PageTitle title="Ayuda del panel del artista" intro="Lo que ven las organizaciones (artistas, sellos, distribuidoras…) en Ayuda: cómo funcionan la bolsa, la negociación, los plazos, los avisos y las facturas." />
      {version === undefined ? (
        <p role="alert" className="card text-sm text-danger">No se ha podido leer la versión actual de la ayuda: recarga la página antes de editarla.</p>
      ) : (
        <ArtistHelpForm initial={help} defaults={DEFAULT_ARTIST_HELP} version={version} />
      )}
    </>
  );
}
