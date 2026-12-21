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
        intro="Clips del teléfono del hero: mp4 vertical 9:16, máximo 15 MB."
      />
      <VideoManager initial={items} hasDraft={drafts.has("public.hero_videos")} version={drafts.version("public.hero_videos")} />
      <History sectionKey="public.hero_videos" />
    </>
  );
}
