import { PageTitle } from "@/components/app/ui";
import { requireRole } from "@/lib/auth";
import { DEFAULT_ARTIST_HELP, getArtistHelp } from "@/lib/artist-help";
import { ArtistHelpForm } from "./ArtistHelpForm";

/** Admin → Panel → Ayuda del artista (#249): preguntas frecuentes del panel de las organizaciones. */
export default async function AdminArtistHelp() {
  await requireRole("admin");
  const help = await getArtistHelp();
  return (
    <>
      <PageTitle title="Ayuda del panel del artista" intro="Lo que ven las organizaciones (artistas, sellos, distribuidoras…) en Ayuda: cómo funcionan la bolsa, la negociación, los plazos, los avisos y las facturas." />
      <ArtistHelpForm initial={help} defaults={DEFAULT_ARTIST_HELP} />
    </>
  );
}
