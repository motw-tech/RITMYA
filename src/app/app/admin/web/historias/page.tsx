import { Card, PageTitle } from "@/components/app/ui";
import { Stories } from "@/components/site/Stories";
import { requireRole } from "@/lib/auth";
import { getDraftKeys, getStories } from "@/lib/config";
import { StoriesManager } from "./StoriesManager";
import { History } from "../_shared/History";
import { navLinksTo } from "../_shared/page-data";

export default async function Page() {
  await requireRole("admin");
  const [stories, drafts, links] = await Promise.all([getStories("editor"), getDraftKeys(), navLinksTo("#historias")]);
  return (
    <>
      <PageTitle title="5 · Historias" intro="Carrusel de resultados de campañas reales y reseñas de creadores, tras los pasos. Para opiniones en texto sin cifras usa 6 · Testimonios." />
      <StoriesManager initial={stories} hasDraft={drafts.has("public.stories")} version={drafts.version("public.stories")} navLinks={links} />
      <History sectionKey="public.stories" />
      <Card title="Vista previa (lo guardado)" className="mt-8 overflow-hidden">
        <p className="help mb-3">{stories.cards.length ? "Así se ve la sección con lo último guardado." : "Sin tarjetas reales la sección no se publica. Así quedaría, con tarjetas de ejemplo:"}</p>
        <div data-site className="vz-preview overflow-hidden [contain:inline-size] -mx-6 [zoom:0.6]">
          <Stories content={stories} preview />
        </div>
      </Card>
    </>
  );
}
