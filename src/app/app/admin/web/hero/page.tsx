import { Card, PageTitle } from "@/components/app/ui";
import { requireRole } from "@/lib/auth";
import { getDraftKeys, getHero, getHomeStats } from "@/lib/config";
import { HeroForm } from "./HeroForm";
import { StatsForm } from "../_shared/ContentForms";
import { History } from "../_shared/History";

export default async function Page() {
  await requireRole("admin");
  const [hero, stats, drafts] = await Promise.all([getHero("editor"), getHomeStats("editor"), getDraftKeys()]);
  return (
    <>
      <PageTitle title="1 · Hero" intro="Lo primero que se ve: titular, frases que rotan, párrafo y botones. Los vídeos del móvil se gestionan en el apartado 2." />
      <div className="space-y-6">
        <Card title="Textos y botones">
          <HeroForm initial={hero} hasDraft={drafts.has("public.hero")} version={drafts.version("public.hero")} />
          <History sectionKey="public.hero" />
        </Card>
        <Card title="Píldora de cifras (opcional)">
          <p className="help mb-3">Encima del titular, en lugar del texto pequeño, se muestran las cifras mayores que 0: “+N creadores ya se han unido · +N vídeos publicados · +N views conseguidas”. Con todo a 0 no se muestra.</p>
          <StatsForm initial={stats} hasDraft={drafts.has("public.home_stats")} version={drafts.version("public.home_stats")} />
        </Card>
      </div>
    </>
  );
}
