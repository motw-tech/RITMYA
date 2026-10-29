import { PageTitle } from "@/components/app/ui";
import { requireRole } from "@/lib/auth";
import { getHeroVideos } from "@/lib/config";
import { VideoManager } from "./VideoManager";

export default async function Page() {
  await requireRole("admin");
  const items = await getHeroVideos();
  return (
    <>
      <PageTitle title="2 · Vídeos del móvil" intro="Los clips que se deslizan en el teléfono del hero. Sube mp4 en vertical (9:16), máximo 100 MB. Arrancan en silencio; el visitante puede activar el sonido y dar me gusta (solo visual)." />
      <VideoManager initial={items} />
    </>
  );
}
