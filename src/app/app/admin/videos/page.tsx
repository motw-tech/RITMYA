import { PageTitle } from "@/components/app/ui";
import { requireRole } from "@/lib/auth";
import { getHeroVideos } from "@/lib/config";
import { VideoManager } from "./VideoManager";

export default async function AdminVideos() {
  await requireRole("admin");
  const items = await getHeroVideos();
  return (
    <>
      <PageTitle title="Vídeos del móvil" intro="Los clips que se deslizan en el teléfono de la home, cada 6,5 segundos. Sube mp4 en vertical (9:16), máximo 100 MB. Arrancan en silencio; el visitante puede activar el sonido con el botón del móvil y dar “me gusta” al corazón (solo visual, no se guarda)." />
      <VideoManager initial={items} />
    </>
  );
}
