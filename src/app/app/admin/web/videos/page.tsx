import { PageTitle } from "@/components/app/ui";
import { requireRole } from "@/lib/auth";
import { getDraftKeys, getHeroVideos } from "@/lib/config";
import { VideoManager } from "./VideoManager";
import { History } from "../_shared/History";

export default async function Page() {
  await requireRole("admin");
  const [items, drafts] = await Promise.all([getHeroVideos("editor"), getDraftKeys()]);
  return (
    <>
      <PageTitle
        title="2 · Vídeos del móvil"
        intro="Los clips que se deslizan en el teléfono del hero. Sube mp4 en vertical (9:16), máximo 15 MB: exporta a 720×1280, H.264, 1–2 Mbps y sin audio si no lo necesitas. Solo se descarga el vídeo visible; el visitante puede pausarlos, activar el sonido y dar me gusta (solo visual)."
      />
      <VideoManager initial={items} hasDraft={drafts.has("public.hero_videos")} version={drafts.version("public.hero_videos")} />
      <History sectionKey="public.hero_videos" />
    </>
  );
}
