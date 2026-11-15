import { Card, PageTitle } from "@/components/app/ui";
import { Showcase } from "@/components/site/Showcase";
import { requireRole } from "@/lib/auth";
import { getDraftKeys, getShowcase } from "@/lib/config";
import { ShowcaseManager } from "./ShowcaseManager";
import { History } from "../_shared/History";
import { navLinksTo } from "../_shared/page-data";

export default async function Page() {
  await requireRole("admin");
  const [showcase, drafts, links] = await Promise.all([getShowcase("editor"), getDraftKeys(), navLinksTo("#creadores")]);
  return (
    <>
      <PageTitle title="3 · Presentación" intro="Titular grande, carrusel de tarjetas y botones. Ahora mismo no se muestra en la portada: se quitó con el rediseño editorial de la web." />
      <ShowcaseManager initial={showcase} hasDraft={drafts.has("public.showcase")} version={drafts.version("public.showcase")} navLinks={links} />
      <History sectionKey="public.showcase" />
      <Card title="Vista previa (lo guardado)" className="mt-8 overflow-hidden">
        <p className="help mb-3">{showcase.cards.length ? "Así se ve la sección con lo último guardado." : "Sin tarjetas reales la sección no se publica. Así quedaría, con tarjetas de ejemplo:"}</p>
        <div data-site className="vz-preview overflow-hidden [contain:inline-size] pointer-events-none -mx-6 [zoom:0.6] [&_.vz-marquee]:![animation-play-state:paused]" aria-hidden>
          <Showcase content={showcase} preview />
        </div>
      </Card>
    </>
  );
}
